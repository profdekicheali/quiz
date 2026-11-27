/**
 * Diagnostic reasoning engine.
 *
 * Instead of only listing codes, it:
 *  1. turns codes, freeze-frame, live data and driver symptoms into evidence,
 *  2. scores every root cause with a naive-Bayes model (prior odds × likelihood ratios,
 *     with diminishing weight for correlated codes),
 *  3. detects causal chains (which codes are consequences of others),
 *  4. flags developing problems before a code is set (early warnings),
 *  5. outputs a drive-safety verdict, health scores and an ordered test plan.
 */
import { CAUSES, SYSTEM_NAMES, type System } from "../kb/causes";
import { lookupDtc, type Severity } from "../kb/dtcs";
import { SYMPTOMS } from "../kb/symptoms";
import type { LiveKey } from "../obd/pids";
import type { AnalysisResult, Chain, DtcView, Evidence, Finding, RankedCause, Sample, ScanData, WorkshopStat } from "./types";
import { dieselEvidence } from "./diesel";

// ---------- statistics helpers ----------
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const std = (a: number[]) => {
  const m = mean(a);
  if (m === null || a.length < 2) return null;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const vals = (s: Sample[], k: LiveKey) => s.map((x) => x.v[k]).filter((x): x is number => typeof x === "number");
const max = (a: number[]) => (a.length ? Math.max(...a) : null);
const min = (a: number[]) => (a.length ? Math.min(...a) : null);
const r1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** Count rich/lean crossings of an O2 narrowband signal with hysteresis. */
export function o2Crossings(signal: number[], lo = 0.3, hi = 0.6): number {
  let state: "lean" | "rich" | null = null;
  let n = 0;
  for (const v of signal) {
    const s = v >= hi ? "rich" : v <= lo ? "lean" : null;
    if (s && state && s !== state) n++;
    if (s) state = s;
  }
  return n;
}

/** Theoretical mass air flow (g/s) at 100% volumetric efficiency from speed-density. */
function theoreticalMaf(mapKpa: number, iatC: number, rpm: number, dispL: number): number {
  const rho = (mapKpa * 1000) / (287.05 * (iatC + 273.15)); // kg/m3
  const vol = (dispL / 1000) * (rpm / 120); // m3/s (4-stroke)
  return rho * vol * 1000;
}

export interface Features {
  running: boolean;
  idle: Sample[];
  high: Sample[];
  trimIdleB1: number | null;
  trimHighB1: number | null;
  trimIdleB2: number | null;
  trimHighB2: number | null;
  ltftB1: number | null;
  rpmIdleMean: number | null;
  rpmIdleStd: number | null;
  coolantMax: number | null;
  coolantMin: number | null;
  runtimeMax: number | null;
  mafIdle: number | null;
  mafPerLitreIdle: number | null;
  veIdle: number | null;
  veHigh: number | null;
  o2UpRange: number | null;
  o2DownRange: number | null;
  o2UpMean: number | null;
  o2DownMean: number | null;
  o2UpCrossRate: number | null;
  o2DownCrossRate: number | null;
  runningVolts: number | null;
  offVolts: number | null;
  timingHigh: number | null;
}

export function extractFeatures(d: ScanData): Features {
  const s = d.samples;
  const running = s.some((x) => (x.v.rpm ?? 0) > 350);
  const idle = s.filter((x) => (x.v.rpm ?? 0) > 400 && (x.v.rpm ?? 0) < 1200 && (x.v.speed ?? 0) < 3 && (x.v.throttle ?? 0) < 25);
  const high = s.filter((x) => (x.v.rpm ?? 0) >= 1900 && (x.v.rpm ?? 0) <= 3500);
  const totTrim = (arr: Sample[], st: LiveKey, lt: LiveKey) => {
    const t = arr.filter((x) => x.v[st] !== undefined && x.v[lt] !== undefined).map((x) => (x.v[st] as number) + (x.v[lt] as number));
    return mean(t);
  };
  const ve = (arr: Sample[]) => {
    const r = arr
      .filter((x) => x.v.maf !== undefined && x.v.map !== undefined && x.v.iat !== undefined && x.v.rpm)
      .map((x) => (x.v.maf as number) / theoreticalMaf(x.v.map as number, x.v.iat as number, x.v.rpm as number, d.vehicle.displacementL));
    return mean(r);
  };
  const o2Samples = s.filter((x) => x.phase === "o2" || x.phase === "high");
  const o2dur = o2Samples.length > 1 ? (o2Samples[o2Samples.length - 1].t - o2Samples[0].t) / 1000 : 0;
  const up = vals(o2Samples, "o2b1s1");
  const down = vals(o2Samples, "o2b1s2");
  const mafIdle = mean(vals(idle, "maf"));
  const runVolts = [...vals(s.filter((x) => (x.v.rpm ?? 0) > 350), "moduleVoltage")];
  if (d.battery?.engineRunning && d.battery.volts) runVolts.push(d.battery.volts);

  return {
    running,
    idle,
    high,
    trimIdleB1: totTrim(idle, "stft1", "ltft1"),
    trimHighB1: totTrim(high, "stft1", "ltft1"),
    trimIdleB2: totTrim(idle, "stft2", "ltft2"),
    trimHighB2: totTrim(high, "stft2", "ltft2"),
    ltftB1: mean(vals(s, "ltft1")),
    rpmIdleMean: mean(vals(idle, "rpm")),
    rpmIdleStd: std(vals(idle, "rpm")),
    coolantMax: max(vals(s, "coolant")),
    coolantMin: min(vals(s, "coolant")),
    runtimeMax: max(vals(s, "runtime")),
    mafIdle,
    mafPerLitreIdle: mafIdle === null ? null : mafIdle / d.vehicle.displacementL,
    veIdle: ve(idle),
    veHigh: ve(high),
    o2UpRange: up.length > 4 ? (max(up)! - min(up)!) : null,
    o2DownRange: down.length > 4 ? (max(down)! - min(down)!) : null,
    o2UpMean: mean(up),
    o2DownMean: mean(down),
    o2UpCrossRate: up.length > 8 && o2dur > 3 ? o2Crossings(up) / o2dur : null,
    o2DownCrossRate: down.length > 8 && o2dur > 3 ? o2Crossings(down) / o2dur : null,
    runningVolts: mean(runVolts),
    offVolts: d.battery && !d.battery.engineRunning ? d.battery.volts : null,
    timingHigh: mean(vals(high, "timing")),
  };
}

// ---------- main analysis ----------
const SEV_RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };
const SEV_PENALTY: Record<Severity, number> = { critical: 45, high: 25, medium: 14, low: 6 };

export function analyze(d: ScanData, workshop: WorkshopStat[] = []): AnalysisResult {
  const fuel = d.vehicle.fuel;
  const f = extractFeatures(d);
  const ev: Record<string, Evidence[]> = {};
  const add = (cause: string, lr: number, text: string, source: Evidence["source"]) => {
    if (!CAUSES[cause]) return;
    (ev[cause] ??= []).push({ lr, text, source });
  };
  const findings: Finding[] = [];
  const chains: Chain[] = [];
  const penalties: Partial<Record<System, number>> = {};
  const penalize = (sys: System, p: number) => (penalties[sys] = (penalties[sys] ?? 0) + p);

  // ---- 1. DTC evidence ----
  const dtcs: DtcView[] = [];
  const seen = new Set<string>();
  const kinds: [keyof ScanData["dtcs"], DtcView["kind"]][] = [
    ["stored", "stored"],
    ["permanent", "permanent"],
    ["pending", "pending"],
  ];
  for (const [key, kind] of kinds) {
    for (const code of d.dtcs[key]) {
      if (seen.has(code)) continue;
      seen.add(code);
      const info = lookupDtc(code, fuel);
      dtcs.push({ code, kind, desc: info.desc, severity: info.severity, drive: info.drive });
      const weight = kind === "pending" ? 0.7 : 1; // pending = seen once, less certain
      for (const [cause, lr] of Object.entries(info.causes)) {
        add(cause, Math.pow(lr, weight), `الكود ${code}: ${info.desc}${kind === "pending" ? " (معلّق)" : ""}`, "dtc");
      }
      const topCause = Object.entries(info.causes).sort((a, b) => b[1] - a[1])[0]?.[0];
      penalize(topCause ? CAUSES[topCause].system : guessSystem(code), SEV_PENALTY[info.severity] * weight);
    }
  }
  for (const m of d.moduleDtcs ?? []) {
    const key = m.ecu + ":" + m.code;
    if (seen.has(m.code) || seen.has(key)) continue;
    seen.add(key);
    const info = lookupDtc(m.code, fuel);
    const weight = m.confirmed ? 1 : 0.7;
    dtcs.push({ code: m.code, ecu: m.ecu, kind: m.confirmed ? "stored" : "pending", desc: info.desc, severity: info.severity, drive: info.drive });
    for (const [cause, lr] of Object.entries(info.causes)) add(cause, Math.pow(lr, weight), `${m.ecu}: الكود ${m.code} — ${info.desc}`, "dtc");
    const topCause = Object.entries(info.causes).sort((a, b) => b[1] - a[1])[0]?.[0];
    penalize(topCause ? CAUSES[topCause].system : guessSystem(m.code), SEV_PENALTY[info.severity] * weight);
  }
  const codes = [...seen].map((c) => (c.includes(":") ? c.split(":")[1] : c));
  const has = (re: RegExp) => codes.filter((c) => re.test(c));

  // ---- 2. Code-pattern reasoning & causal chains ----
  const misfires = has(/^P030[0-9]|^P031[0-2]/);
  const cylMisfires = misfires.filter((c) => c !== "P0300");
  const lean = has(/^P0171|^P0174|^P2187|^P2189/);
  const rich = has(/^P0172|^P0175|^P2188/);
  const cat = has(/^P042\d|^P043\d/);
  const uCodes = has(/^U/);
  const lowVolt = has(/^P0562/);
  const timing = has(/^P001[0-9]|^P002[0-5]/);
  const lowSensorInputs = has(/^P0(107|112|117|122|182|197|222|342|452|532|642)$/);

  if (lean.length >= 2) {
    ["vacuum_leak", "maf_dirty", "fuel_pump_weak"].forEach((c) => add(c, 1.6, "خليط فقير على البنكين معًا يشير لسبب مشترك (هواء غير محسوب أو إمداد وقود).", "pattern"));
    ["injector_clogged", "exhaust_leak"].forEach((c) => add(c, 0.6, "الخلل على البنكين معًا يستبعد سببًا خاصًا بأسطوانة واحدة.", "pattern"));
  } else if (lean.length === 1 && d.dtcs.stored.length + d.dtcs.pending.length > 0 && f.trimIdleB2 !== null) {
    add("vacuum_leak", 1.4, "خليط فقير على بنك واحد فقط: غالبًا تسريب في جوان المشعب لجهة واحدة أو بخاخ.", "pattern");
    add("injector_clogged", 1.8, "خليط فقير على بنك واحد فقط.", "pattern");
    add("maf_dirty", 0.5, "MAF يؤثر على البنكين معًا، والخلل هنا في بنك واحد.", "pattern");
  }
  if (misfires.length && lean.length) {
    chains.push({ primary: lean.join("، "), secondary: misfires, explanation: "الاحتراق الناقص هنا غالبًا نتيجة للخليط الفقير. عالج سبب الخليط الفقير أولًا قبل تغيير البواجي أو الكويلات." });
    add("vacuum_leak", 1.5, "اجتماع الخليط الفقير مع الاحتراق الناقص.", "pattern");
    add("ignition_coil", 0.6, "الاحتراق الناقص مفسَّر بالخليط الفقير.", "pattern");
  }
  if (cylMisfires.length === 1) {
    add("ignition_coil", 1.5, `احتراق ناقص في أسطوانة واحدة (${cylMisfires[0]}) يرجّح عطلًا خاصًا بهذه الأسطوانة.`, "pattern");
    add("vacuum_leak", 0.5, "تسريب الهواء عادةً يؤثر على عدة أسطوانات.", "pattern");
    add("fuel_pump_weak", 0.4, "ضعف المضخة يؤثر على جميع الأسطوانات.", "pattern");
  }
  if (cylMisfires.length >= 2 && !misfires.includes("P0300")) {
    add("low_compression", 1.4, "احتراق ناقص في أكثر من أسطوانة محددة.", "pattern");
  }
  if (misfires.length && cat.length) {
    chains.push({ primary: misfires.join("، "), secondary: cat, explanation: "الاحتراق الناقص يرسل وقودًا غير محترق للمحفز فيُسخّنه ويتلفه. لا تستبدل المحفز قبل إصلاح الاحتراق الناقص ثم إعادة الفحص بعد 200 كم." });
  }
  if ((lean.length || rich.length) && cat.length) {
    chains.push({ primary: [...lean, ...rich].join("، "), secondary: cat, explanation: "خلل نسبة الخليط يربك حكم الكمبيوتر على كفاءة المحفز. صحّح الخليط أولًا." });
    add("catalyst", 0.6, "كود المحفز قد يكون ثانويًا لخلل الخليط.", "pattern");
  }
  if (uCodes.length && (lowVolt.length || (f.offVolts !== null && f.offVolts < 12.0) || (f.runningVolts !== null && f.runningVolts < 12.8))) {
    chains.push({ primary: lowVolt[0] ?? "جهد منخفض", secondary: uCodes, explanation: "أكواد فقدان الاتصال (U) تظهر كثيرًا بسبب جهد منخفض. اشحن/افحص البطارية والدينمو ثم امسح الأكواد قبل البحث في الشبكة." });
    if (f.runningVolts !== null && f.runningVolts < 13.0) add("alternator", 2.5, "أكواد U مع جهد تشغيل منخفض (الدينمو لا يشحن).", "pattern");
    else add("battery_weak", 2.5, "أكواد U مع جهد منخفض.", "pattern");
    add("can_wiring", 0.5, "أكواد U مفسَّرة بالجهد المنخفض.", "pattern");
  }
  if (uCodes.length >= 3) add("can_wiring", 1.8, "فقدان الاتصال مع عدة وحدات يشير لخلل في الشبكة نفسها أو تغذيتها.", "pattern");
  if (timing.length) {
    add("vvt_solenoid", 1.3, "أكواد التوقيت المتغير ترتبط كثيرًا بمستوى وجودة الزيت.", "pattern");
    if (timing.some((c) => /P001[6-9]/.test(c)) && timing.some((c) => /P001[0-4]/.test(c))) {
      chains.push({ primary: "مستوى/ضغط الزيت أو صمام VVT", secondary: timing, explanation: "ابدأ بتغيير الزيت بالمواصفة الصحيحة قبل فك سلسلة التوقيت." });
    }
  }
  if (lowSensorInputs.length >= 2) {
    chains.push({ primary: "دائرة مرجع 5 فولت المشتركة", secondary: lowSensorInputs, explanation: "عدة حساسات مختلفة تقرأ منخفضًا في نفس الوقت: غالبًا قصر في دائرة 5 فولت المشتركة أو أرضي الحساسات، وليس تلف كل الحساسات." });
    add("wiring_ground", 6, "عدة حساسات بإشارة منخفضة في وقت واحد.", "pattern");
  }
  if (has(/^P0335/).length && has(/^P0340/).length) {
    add("wiring_ground", 2, "كودا الكرنك والكامة معًا: افحص التغذية المشتركة للحساسين.", "pattern");
    add("timing_chain", 1.8, "كودا الكرنك والكامة معًا قد يشيران لقفز السلسلة.", "pattern");
  }
  if (has(/^P0101/).length && lean.length) {
    chains.push({ primary: "P0101", secondary: lean, explanation: "حساس MAF يقرأ أقل من الحقيقة فيظن الكمبيوتر أن الخليط فقير." });
    add("maf_dirty", 1.8, "P0101 مع خليط فقير.", "pattern");
  }

  // ---- 3. Live data evidence ----
  const dispL = d.vehicle.displacementL;
  if (f.running) {
    const tI = f.trimIdleB1;
    const tH = f.trimHighB1;
    if (tI !== null) {
      const st = Math.abs(tI) > 15 ? "bad" : Math.abs(tI) > 8 ? "warn" : "ok";
      findings.push({ status: st, title: "تصحيح الوقود الكلي (بنك 1) في الخمول", detail: `${tI > 0 ? "+" : ""}${r1(tI)}% ${tI > 8 ? "← الكمبيوتر يضيف وقودًا (خليط فقير)" : tI < -8 ? "← الكمبيوتر يقلل الوقود (خليط غني)" : "ضمن الطبيعي (±8%)"}` });
    }
    if (tH !== null) {
      findings.push({ status: Math.abs(tH) > 15 ? "bad" : Math.abs(tH) > 8 ? "warn" : "ok", title: "تصحيح الوقود الكلي (بنك 1) عند 2500 دورة", detail: `${tH > 0 ? "+" : ""}${r1(tH)}%` });
    }
    if (tI !== null && tI > 8) {
      if (tH !== null) {
        if (tH < tI - 6) {
          add("vacuum_leak", 3.5, `التصحيح فقير في الخمول (${r1(tI)}%) ويتحسن عند الدورات العالية (${r1(tH)}%): بصمة تسريب هواء، لأن نسبة الهواء المتسرب تصغر مع زيادة التدفق.`, "live");
          add("pcv", 1.8, "التصحيح يتحسن مع الدورات (تسريب هواء).", "live");
          add("maf_dirty", 0.45, "لو كان MAF هو السبب لبقي الخليط فقيرًا أو ساء مع الدورات.", "live");
          add("fuel_pump_weak", 0.4, "ضعف المضخة يسوء مع الحمل، لا يتحسن.", "live");
        } else if (tH >= tI - 2) {
          add("maf_dirty", 2.2, `الخليط فقير في الخمول والدورات العالية معًا (${r1(tI)}% → ${r1(tH)}%): يشير إلى MAF يقرأ أقل أو ضعف إمداد الوقود.`, "live");
          add("fuel_pump_weak", 2.0, "الخليط فقير في كل الدورات.", "live");
          add("fuel_filter", 1.5, "الخليط فقير في كل الدورات.", "live");
          add("vacuum_leak", 0.5, "تسريب الهواء عادةً يقل أثره مع الدورات العالية.", "live");
          if (tH > tI + 4) add("fuel_pump_weak", 1.6, "الخليط يزداد فقرًا مع زيادة الطلب على الوقود.", "live");
        }
      } else {
        add("vacuum_leak", 1.5, `خليط فقير في الخمول (${r1(tI)}%).`, "live");
        add("maf_dirty", 1.3, "خليط فقير في الخمول.", "live");
        findings.push({ status: "info", title: "اختبار 2500 دورة غير متوفر", detail: "أجرِ الفحص العميق لتمييز تسريب الهواء عن ضعف MAF/المضخة." });
      }
      if (!lean.length) {
        findings.push({ status: "warn", title: "إنذار مبكر: الخليط يميل للفقر", detail: "التصحيح مرتفع لكن لم يُسجَّل كود بعد. غالبًا سيظهر P0171 قريبًا.", early: true });
      }
    }
    if (tI !== null && tI < -8) {
      add("injector_leak", 2.2, `خليط غني في الخمول (${r1(tI)}%).`, "live");
      add("evap_purge", 1.6, "خليط غني في الخمول.", "live");
      add("o2_upstream", 1.4, "خليط غني في الخمول.", "live");
      if (!rich.length) findings.push({ status: "warn", title: "إنذار مبكر: الخليط يميل للغنى", detail: "استهلاك وقود أعلى واحتمال ظهور P0172 لاحقًا.", early: true });
    }
    if (tI !== null && Math.abs(tI) <= 6 && (tH === null || Math.abs(tH) <= 6)) {
      ["vacuum_leak", "maf_dirty", "fuel_pump_weak", "injector_leak", "fuel_filter"].forEach((c) => add(c, lean.length || rich.length ? 0.55 : 0.4, "تصحيحات الوقود طبيعية الآن.", "live"));
    }
    // bank balance
    if (f.trimIdleB1 !== null && f.trimIdleB2 !== null && Math.abs(f.trimIdleB1 - f.trimIdleB2) > 10) {
      findings.push({ status: "warn", title: "فرق كبير بين البنكين", detail: `بنك1 ${r1(f.trimIdleB1)}% / بنك2 ${r1(f.trimIdleB2)}% — السبب في جهة واحدة من المحرك (جوان مشعب، بخاخ، تسريب عادم قبل الحساس).` });
      add("injector_clogged", 1.8, "فرق التصحيح بين البنكين.", "live");
      add("exhaust_leak", 1.6, "فرق التصحيح بين البنكين.", "live");
      add("maf_dirty", 0.5, "MAF لا يسبب فرقًا بين البنكين.", "live");
    }
    // idle stability
    if (f.rpmIdleStd !== null) {
      const rough = f.rpmIdleStd > 45;
      findings.push({ status: rough ? "warn" : "ok", title: "ثبات الخمول", detail: `متوسط ${Math.round(f.rpmIdleMean ?? 0)} دورة، تذبذب ±${Math.round(f.rpmIdleStd)} ${rough ? "← خمول غير مستقر" : ""}` });
      if (rough) {
        ["spark_plug", "ignition_coil", "vacuum_leak", "throttle_dirty", "egr_stuck_open"].forEach((c) => add(c, 1.4, `تذبذب الخمول ±${Math.round(f.rpmIdleStd!)} دورة.`, "live"));
        if (!misfires.length) findings.push({ status: "warn", title: "إنذار مبكر: احتمال احتراق ناقص", detail: "تذبذب الخمول قد يسبق ظهور أكواد P030x.", early: true });
      }
    }
    // airflow plausibility
    if (fuel !== "diesel" && (f.veHigh !== null || f.veIdle !== null)) {
      const v = f.veHigh ?? f.veIdle!;
      const lowAir = v < (f.veHigh !== null ? 0.6 : 0.45);
      findings.push({ status: lowAir ? "warn" : "ok", title: "تطابق MAF مع ضغط المشعب (الكفاءة الحجمية المحسوبة)", detail: `${Math.round(v * 100)}% ${lowAir ? "← حساس MAF يقيس هواءً أقل مما يدخل فعليًا" : "ضمن المتوقع"}` });
      if (lowAir) {
        add("maf_dirty", 2.2, `الكفاءة الحجمية المحسوبة ${Math.round(v * 100)}% منخفضة: MAF يقرأ أقل من الهواء الفعلي.`, "live");
        add("vacuum_leak", 1.5, "هواء يدخل دون أن يمر على MAF.", "live");
      } else if (f.veHigh !== null) {
        add("maf_dirty", 0.6, "قراءة MAF متسقة مع ضغط المشعب.", "live");
      }
    } else if (fuel !== "diesel" && f.mafPerLitreIdle !== null) {
      const low = f.mafPerLitreIdle < 0.9;
      findings.push({ status: low ? "warn" : "ok", title: "تدفق الهواء في الخمول (MAF)", detail: `${r1(f.mafIdle)} g/s لمحرك ${dispL} لتر ${low ? "← منخفض عن المتوقع" : ""}` });
      if (low) add("maf_dirty", 1.8, `قراءة MAF في الخمول منخفضة (${r1(f.mafIdle)} g/s).`, "live");
    }
    // O2 sensors & catalyst
    if (f.o2UpRange !== null) {
      const lazy = f.o2UpRange < 0.45 || (f.o2UpCrossRate !== null && f.o2UpCrossRate < 0.3);
      findings.push({
        status: lazy ? "warn" : "ok",
        title: "نشاط حساس الأكسجين الأمامي",
        detail: `مدى ${r1(f.o2UpRange)}V${f.o2UpCrossRate !== null ? `، ${r1(f.o2UpCrossRate)} تبديل/ث` : ""} ${lazy ? "← بطيء أو عالق" : "يتذبذب بشكل سليم"}`,
      });
      if (lazy) {
        add("o2_upstream", 3, "حساس الأكسجين الأمامي لا يتذبذب بالشكل الطبيعي.", "live");
        if (f.o2UpMean !== null && f.o2UpMean < 0.3) add("vacuum_leak", 1.3, "الحساس الأمامي عالق على فقير.", "live");
        if (!has(/^P013[0-4]/).length) findings.push({ status: "warn", title: "إنذار مبكر: حساس الأكسجين يشيخ", detail: "استجابة بطيئة قد تسبب استهلاكًا زائدًا قبل أن يظهر كود P0133.", early: true });
      }
      if (f.o2DownRange !== null && !lazy) {
        const ratio = f.o2DownRange / f.o2UpRange;
        const rateRatio = f.o2UpCrossRate && f.o2DownCrossRate !== null ? f.o2DownCrossRate / f.o2UpCrossRate : null;
        const catBad = ratio > 0.7 || (rateRatio !== null && rateRatio > 0.6);
        findings.push({
          status: catBad ? "bad" : "ok",
          title: "كفاءة المحفز (مقارنة الحساس الخلفي بالأمامي)",
          detail: catBad
            ? `الحساس الخلفي يتذبذب مثل الأمامي (نسبة ${Math.round(ratio * 100)}%): المحفز لا يخزن الأكسجين.`
            : `الحساس الخلفي ثابت (نسبة ${Math.round(ratio * 100)}%، متوسط ${r1(f.o2DownMean)}V): المحفز يعمل.`,
        });
        if (catBad) {
          add("catalyst", 3.5, `الحساس الخلفي يعكس تذبذب الأمامي (${Math.round(ratio * 100)}%).`, "live");
          add("o2_downstream", 0.6, "الحساس الخلفي حي ويتفاعل، فهو غالبًا سليم.", "live");
          if (!cat.length) findings.push({ status: "warn", title: "إنذار مبكر: المحفز يضعف", detail: "قد يظهر كود P0420 قريبًا.", early: true });
        } else {
          add("catalyst", 0.35, "الحساس الخلفي مستقر ويدل على محفز يعمل.", "live");
          if (cat.length) {
            add("o2_downstream", 1.8, "المحفز يبدو سليمًا من البيانات الحية، فقد يكون الحساس الخلفي أو تسريب عادم هو سبب الكود.", "live");
            add("exhaust_leak", 1.5, "كود المحفز مع بيانات حية سليمة.", "live");
          }
        }
        if (f.o2DownRange < 0.08 && f.o2DownMean !== null && f.o2DownMean < 0.15) {
          add("o2_downstream", 3, "الحساس الخلفي ميت (جهد قريب من الصفر وثابت).", "live");
        }
      }
    }
    // charging
    if (f.runningVolts !== null) {
      const v = f.runningVolts;
      const st = v < 13.0 || v > 15.0 ? "bad" : v < 13.4 ? "warn" : "ok";
      findings.push({ status: st, title: "جهد الشحن والمحرك يعمل", detail: `${r1(v)}V ${v < 13.0 ? "← الدينمو لا يشحن بشكل كافٍ" : v > 15.0 ? "← شحن زائد يضر البطارية والوحدات" : v < 13.4 ? "← على الحد الأدنى" : "طبيعي"}` });
      if (v < 13.0) {
        add("alternator", 5, `جهد التشغيل ${r1(v)}V أقل من 13V.`, "live");
        add("battery_weak", 0.5, "ضعف البطارية هنا غالبًا نتيجة لعدم الشحن، لا سبب أصلي. اشحن البطارية بعد إصلاح الدينمو ثم أعد اختبارها.", "pattern");
        if (f.offVolts !== null && f.offVolts < 12.4) chains.push({ primary: "الدينمو / دائرة الشحن", secondary: ["بطارية مفرغة"], explanation: "البطارية مفرغة لأن الدينمو لا يشحنها. استبدال البطارية وحده لن يحل المشكلة." });
        penalize("electrical", 25);
      } else if (v > 15.0) {
        add("alternator", 6, `جهد التشغيل ${r1(v)}V مرتفع.`, "live");
        penalize("electrical", 25);
      } else if (v >= 13.4) add("alternator", 0.3, "الشحن طبيعي.", "live");
    }
    // cooling
    if (f.coolantMax !== null) {
      if (f.coolantMax >= 108) {
        findings.push({ status: "bad", title: "حرارة المحرك مرتفعة جدًا", detail: `${f.coolantMax}°C ← خطر على جوان الرأس` });
        add("overheating", 6, `حرارة سائل التبريد ${f.coolantMax}°C.`, "live");
        penalize("cooling", 45);
      } else if (f.coolantMax >= 102) {
        findings.push({ status: "warn", title: "حرارة المحرك أعلى من المعتاد", detail: `${f.coolantMax}°C`, early: true });
        add("overheating", 2, `حرارة ${f.coolantMax}°C.`, "live");
        penalize("cooling", 12);
      } else if ((f.runtimeMax ?? 0) > 900 && f.coolantMax < 75) {
        findings.push({ status: "warn", title: "المحرك لا يصل لحرارة التشغيل", detail: `${f.coolantMax}°C بعد ${Math.round((f.runtimeMax ?? 0) / 60)} دقيقة تشغيل ← ثرموستات مفتوح غالبًا`, early: !has(/^P012[58]/).length });
        add("thermostat", 4, `الحرارة لم تتجاوز ${f.coolantMax}°C بعد ${Math.round((f.runtimeMax ?? 0) / 60)} دقيقة.`, "live");
        penalize("cooling", 10);
      } else if (f.coolantMax >= 80) {
        findings.push({ status: "ok", title: "حرارة المحرك", detail: `${f.coolantMax}°C طبيعية` });
        add("thermostat", has(/^P012[58]/).length ? 0.6 : 0.4, "المحرك وصل لحرارة التشغيل الطبيعية.", "live");
      }
    }
    if (f.timingHigh !== null && f.timingHigh < 12) {
      findings.push({ status: "warn", title: "توقيت الشرارة متأخر عند 2500 دورة", detail: `${r1(f.timingHigh)}° ← قد يكون الكمبيوتر يؤخر التوقيت بسبب طرق (Knock)` });
      add("knock_sensor", 1.8, "تأخير توقيت الشرارة تحت الحمل.", "live");
    }
  } else if (d.samples.length) {
    findings.push({ status: "info", title: "المحرك متوقف أثناء القراءة", detail: "شغّل المحرك للحصول على تحليل البيانات الحية الكامل." });
  }

  // battery (engine off)
  if (f.offVolts !== null) {
    const v = f.offVolts;
    findings.push({ status: v < 12.2 ? "bad" : v < 12.45 ? "warn" : "ok", title: "جهد البطارية والمحرك مطفأ", detail: `${r1(v)}V ${v < 12.2 ? "← بطارية ضعيفة/مفرغة" : v < 12.45 ? "← شحن جزئي" : "ممتاز"}`, early: v >= 12.2 && v < 12.45 });
    if (v < 12.2) {
      add("battery_weak", 4, `جهد البطارية ${r1(v)}V.`, "live");
      penalize("electrical", 20);
    } else if (v >= 12.5) add("battery_weak", 0.5, "جهد البطارية جيد.", "live");
  }

  // ---- 3b. Diesel requested vs actual ----
  if (fuel === "diesel" && f.running) dieselEvidence(d.samples, codes, add, findings);

  // ---- 3c. Workshop history: repairs confirmed on similar cases ----
  for (const w of workshop) {
    if (w.total < 2 || w.matches === 0) continue;
    const share = w.matches / w.total;
    add(w.causeId, Math.min(5, 1 + share * 4), `في ورشتك: ${w.matches} من ${w.total} حالات مشابهة كان السبب الفعلي هذا.`, "workshop");
  }

  // ---- 4. Freeze frame ----
  if (d.freeze?.dtc) {
    const fv = d.freeze.values;
    const parts: string[] = [];
    if (fv.rpm !== undefined) parts.push(`${Math.round(fv.rpm)} دورة`);
    if (fv.load !== undefined) parts.push(`حمل ${Math.round(fv.load)}%`);
    if (fv.coolant !== undefined) parts.push(`حرارة ${fv.coolant}°C`);
    if (fv.speed !== undefined) parts.push(`${fv.speed} كم/س`);
    findings.push({ status: "info", title: `لقطة التجميد للكود ${d.freeze.dtc}`, detail: parts.join("، ") || "—" });
    const isMis = /^P03/.test(d.freeze.dtc);
    if (isMis && fv.coolant !== undefined && fv.coolant < 50) {
      add("spark_plug", 1.5, "الاحتراق الناقص حدث والمحرك بارد (رطوبة/بواجي).", "freeze");
      add("injector_clogged", 1.3, "الاحتراق الناقص عند البرودة.", "freeze");
    }
    if (isMis && fv.load !== undefined && fv.load > 60) {
      add("ignition_coil", 1.8, `الاحتراق الناقص حدث تحت حمل عالٍ (${Math.round(fv.load)}%): الكويلات تنهار تحت الجهد العالي.`, "freeze");
      add("vacuum_leak", 0.7, "تسريب الهواء يظهر في الخمول أكثر من الحمل.", "freeze");
    }
    if (isMis && fv.rpm !== undefined && fv.rpm < 1000 && (fv.load ?? 0) < 35) {
      add("vacuum_leak", 1.5, "الاحتراق الناقص حدث في الخمول.", "freeze");
      add("egr_stuck_open", 1.4, "الاحتراق الناقص في الخمول.", "freeze");
    }
    if (/^P017[14]/.test(d.freeze.dtc) && fv.load !== undefined && fv.load > 60) {
      add("fuel_pump_weak", 2, "الخليط الفقير ظهر تحت حمل عالٍ.", "freeze");
      add("vacuum_leak", 0.7, "الخليط الفقير تحت الحمل لا يتوافق مع تسريب هواء.", "freeze");
    }
  }

  // ---- 5. Symptoms ----
  for (const sid of d.symptoms) {
    const s = SYMPTOMS.find((x) => x.id === sid);
    if (!s) continue;
    for (const [cause, lr] of Object.entries(s.causes)) add(cause, lr, `العَرَض: ${s.name}`, "symptom");
  }

  // ---- 6. Readiness monitors ----
  if (d.monitors) {
    const incomplete = d.monitors.monitors.filter((m) => !m.complete);
    if (incomplete.length) {
      findings.push({ status: "info", title: `${incomplete.length} من أنظمة المراقبة غير مكتملة`, detail: `${incomplete.map((m) => m.name).join("، ")}. يحدث هذا بعد مسح الأكواد أو فصل البطارية؛ السيارة قد لا تجتاز فحص الانبعاثات حتى تكتمل.` });
    }
    if (d.monitors.milOn) findings.push({ status: "bad", title: "لمبة فحص المحرك مضاءة", detail: `عدد الأكواد المؤكدة: ${d.monitors.dtcCount}` });
  }

  // ---- 7. Score causes ----
  const causes: RankedCause[] = [];
  for (const [id, list] of Object.entries(ev)) {
    const cause = CAUSES[id];
    const support = list.filter((e) => e.lr > 1);
    if (!support.length) continue;
    let logOdds = Math.log(cause.prior / (1 - cause.prior));
    // diminishing weight for correlated supporting evidence of the same source
    const bySource: Record<string, number[]> = {};
    for (const e of list) (bySource[e.source] ??= []).push(e.lr);
    for (const lrs of Object.values(bySource)) {
      const pos = lrs.filter((x) => x > 1).sort((a, b) => b - a);
      const neg = lrs.filter((x) => x <= 1).sort((a, b) => a - b);
      pos.forEach((lr, i) => (logOdds += Math.log(lr) * Math.pow(0.6, i)));
      neg.forEach((lr, i) => (logOdds += Math.log(lr) * Math.pow(0.7, i)));
    }
    const p = 1 / (1 + Math.exp(-logOdds));
    causes.push({
      id,
      name: cause.name,
      system: cause.system,
      probability: Math.min(0.97, p),
      evidence: dedupeEvidence(list),
      tests: cause.tests,
      parts: cause.parts,
      cost: cause.cost,
      difficulty: cause.difficulty,
      diy: cause.diy,
    });
  }
  causes.sort((a, b) => b.probability - a.probability);
  const topCauses = causes.filter((c) => c.probability >= 0.08).slice(0, 8);

  // ---- 8. Health & verdict ----
  for (const fd of findings) {
    if (fd.status === "warn" && fd.early) penalize(guessSystemFromFinding(fd.title), 5);
  }
  const systems = Object.keys(SYSTEM_NAMES) as System[];
  const systemScores = systems
    .map((s) => ({ system: s, name: SYSTEM_NAMES[s], score: Math.max(0, Math.round(100 - (penalties[s] ?? 0))) }))
    .filter((s) => s.score < 100 || ["fuel", "ignition", "emissions", "cooling", "electrical", "sensors"].includes(s.system));
  const worst = Math.min(...systemScores.map((s) => s.score));
  const avg = systemScores.reduce((a, s) => a + s.score, 0) / systemScores.length;
  const healthScore = Math.round(worst * 0.6 + avg * 0.4);

  const critical = dtcs.filter((x) => x.severity === "critical");
  const overheating = (f.coolantMax ?? 0) >= 108;
  const activeMisfire = misfires.length > 0 && d.dtcs.stored.some((c) => /^P03/.test(c));
  let verdict: AnalysisResult["verdict"];
  if (critical.length || overheating) {
    verdict = { level: "stop", text: critical[0]?.drive ?? "أوقف السيارة: المحرك في حالة قد تسبب تلفًا كبيرًا." };
  } else if (activeMisfire || dtcs.some((x) => SEV_RANK[x.severity] >= 2) || (f.runningVolts !== null && f.runningVolts < 12.8)) {
    verdict = { level: "caution", text: "يمكن القيادة لمسافات قصيرة بحذر وبدون حمل عالٍ، والإصلاح مطلوب قريبًا." };
  } else {
    verdict = { level: "safe", text: dtcs.length ? "آمنة للقيادة؛ الأعطال غير عاجلة لكن يفضل إصلاحها لتجنب تفاقمها." : "لم يتم العثور على أعطال مؤثرة. السيارة آمنة للقيادة." };
  }

  const stats = {
    trimIdleB1: r1(f.trimIdleB1),
    trimHighB1: r1(f.trimHighB1),
    rpmIdle: f.rpmIdleMean === null ? null : Math.round(f.rpmIdleMean),
    coolantMax: f.coolantMax,
    runningVolts: r1(f.runningVolts),
    offVolts: r1(f.offVolts),
    veHigh: f.veHigh === null ? null : Math.round(f.veHigh * 100),
    o2UpRange: r1(f.o2UpRange),
    o2DownRange: r1(f.o2DownRange),
  };

  const summary = buildSummary(dtcs, topCauses, chains, findings, verdict);

  return { verdict, healthScore, systemScores, dtcs, causes: topCauses, findings, chains, stats, summary };
}

function dedupeEvidence(list: Evidence[]): Evidence[] {
  const m = new Map<string, Evidence>();
  for (const e of list) {
    const k = e.text;
    const prev = m.get(k);
    if (!prev || Math.abs(Math.log(e.lr)) > Math.abs(Math.log(prev.lr))) m.set(k, { text: e.text, lr: e.lr, source: e.source });
  }
  return [...m.values()].sort((a, b) => b.lr - a.lr);
}

function guessSystem(code: string): System {
  if (/^U/.test(code)) return "network";
  if (/^C/.test(code)) return "chassis";
  if (/^B/.test(code)) return "electrical";
  if (/^P03/.test(code)) return "ignition";
  if (/^P04/.test(code)) return "emissions";
  if (/^P0[7-9]/.test(code)) return "transmission";
  if (/^P06/.test(code)) return "electrical";
  return "fuel";
}

function guessSystemFromFinding(title: string): System {
  if (/الخليط/.test(title)) return "fuel";
  if (/احتراق/.test(title)) return "ignition";
  if (/المحفز|الأكسجين/.test(title)) return "emissions";
  if (/حرارة/.test(title)) return "cooling";
  if (/بطارية|جهد/.test(title)) return "electrical";
  return "sensors";
}

function buildSummary(dtcs: DtcView[], causes: RankedCause[], chains: Chain[], findings: Finding[], verdict: AnalysisResult["verdict"]): string {
  const lines: string[] = [];
  lines.push(dtcs.length ? `تم العثور على ${dtcs.length} كود عطل.` : "لا توجد أكواد أعطال مسجلة.");
  if (causes[0]) {
    lines.push(`السبب الجذري الأرجح: ${causes[0].name} (${Math.round(causes[0].probability * 100)}%).`);
    if (causes[1]) lines.push(`الاحتمال الثاني: ${causes[1].name} (${Math.round(causes[1].probability * 100)}%).`);
    lines.push(`ابدأ بهذا الاختبار: ${causes[0].tests[0]}`);
  }
  if (chains[0]) lines.push(`ملاحظة ترابط: ${chains[0].explanation}`);
  const early = findings.filter((x) => x.early);
  if (early.length) lines.push(`إنذارات مبكرة: ${early.map((x) => x.title.replace("إنذار مبكر: ", "")).join("، ")}.`);
  lines.push(verdict.text);
  return lines.join("\n");
}
