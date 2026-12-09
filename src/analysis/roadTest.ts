/**
 * Full road test: everything recorded together while driving, then analysed automatically.
 * Driving states (idle, cruise, acceleration, overrun) are detected from the data, so the driver
 * does not have to touch the screen. Marks (📍) are analysed at the exact moment.
 */
import type { LiveValues } from "../obd/elm327";
import { ConsumptionMeter } from "./consumption";

export interface RoadSample {
  /** engine seconds since the start */
  t: number;
  v: LiveValues;
}

export type RoadState = "idle" | "cruise" | "accel" | "overrun" | "other";
export type Level = "ok" | "warn" | "bad" | "unknown";

export interface RoadSection {
  id: "rail" | "boost" | "egr" | "dpf" | "trims" | "maf" | "timing" | "clutch" | "cooling" | "charging" | "consumption";
  ar: string;
  fr: string;
  level: Level;
  detail: string;
}

export interface RoadMark {
  t: number;
  findings: string[];
  values: string;
}

export interface RoadResult {
  durationS: number;
  km: number;
  maxSpeed: number;
  coverage: { idleS: number; cruiseS: number; accelEvents: number; overrunS: number };
  sections: RoadSection[];
  marks: RoadMark[];
  consumption: { l100: number; km: number; liters: number; seconds: number } | null;
  verdict: { level: Level; ar: string; fr: string };
}

const NAMES: Record<RoadSection["id"], [string, string]> = {
  rail: ["ضغط الريل تحت الحمل", "Pression rail en charge"],
  boost: ["ضغط التيربو تحت الحمل", "Pression turbo en charge"],
  egr: ["صمام EGR أثناء السير", "Vanne EGR en roulant"],
  dpf: ["فلتر DPF أثناء السير", "FAP en roulant"],
  trims: ["تصحيحات الوقود تحت الحمل", "Corrections carburant en charge"],
  maf: ["حساس الهواء عند الضغط الكامل", "Débitmètre à pleine charge"],
  timing: ["توقيت الشرارة تحت الحمل", "Avance à l'allumage en charge"],
  clutch: ["الكلتش (انزلاق)", "Embrayage (patinage)"],
  cooling: ["الحرارة أثناء السير", "Température en roulant"],
  charging: ["جهد الشحن أثناء السير", "Tension de charge en roulant"],
  consumption: ["الاستهلاك الحقيقي", "Consommation réelle"],
};

const sec = (id: RoadSection["id"], level: Level, detail: string): RoadSection => ({ id, ar: NAMES[id][0], fr: NAMES[id][1], level, detail });
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Driving state of each sample, from speed, throttle/load and the change of speed. */
export function classify(s: RoadSample[]): RoadState[] {
  return s.map((x, i) => {
    const v = x.v;
    const sp = v.speed ?? 0;
    const prev = s[Math.max(0, i - 1)];
    const dt = Math.max(0.5, x.t - prev.t);
    const acc = ((sp - (prev.v.speed ?? 0)) / 3.6) / dt; // m/s²
    const thr = v.throttle ?? 0;
    const load = v.load ?? 0;
    if (sp < 3 && (v.rpm ?? 0) < 1300) return "idle";
    if ((thr >= 55 || load >= 70) && sp >= 10) return "accel";
    if (thr <= 3 && (v.rpm ?? 0) >= 1200 && sp >= 15 && acc < 0) return "overrun";
    if (sp >= 35 && Math.abs(acc) < 0.6 && thr < 45) return "cruise";
    return "other";
  });
}

/** Clutch slip: during a hard acceleration the engine speed climbs much faster than the road speed. */
export function clutchSlipEvents(s: RoadSample[], st: RoadState[]): { t: number; flare: number }[] {
  const out: { t: number; flare: number }[] = [];
  let i = 0;
  while (i < s.length) {
    if (st[i] !== "accel" || (s[i].v.speed ?? 0) < 25) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < s.length && st[j + 1] === "accel") j++;
    // within this acceleration, look for a 3+ sample stretch where rpm/speed rises by > 12% while speed barely moves
    // compare each sample with the next 1–3 samples (readings do not arrive at perfectly regular intervals)
    for (let a = i; a < j; a++) {
      const A = s[a].v;
      if (!A.rpm || !A.speed) continue;
      let hit = 0;
      for (let b = a + 1; b <= Math.min(j, a + 3) && !hit; b++) {
        const B = s[b].v;
        if (!B.rpm || !B.speed || s[b].t - s[a].t > 4) continue;
        const rA = A.rpm / A.speed;
        const rB = B.rpm / B.speed;
        const rpmUp = (B.rpm - A.rpm) / A.rpm;
        const spUp = (B.speed - A.speed) / A.speed;
        if (rB > rA * 1.1 && rpmUp > 0.08 && spUp < rpmUp / 3) {
          out.push({ t: s[a].t, flare: rB / rA - 1 });
          hit = b;
        }
      }
      if (hit) {
        // skip the rest of this flare so one slip counts once
        a = hit;
        while (a + 1 <= j && s[a + 1].v.rpm && s[a + 1].v.speed && s[a + 1].v.rpm! / s[a + 1].v.speed! >= (s[a].v.rpm! / s[a].v.speed!) * 0.97) a++;
      }
    }
    i = j + 1;
  }
  return out;
}

export function analyzeRoad(s: RoadSample[], o: { fuel: "gasoline" | "diesel"; displacementL: number; manual: boolean; marks?: number[] }): RoadResult {
  const st = classify(s);
  const dur = s.length > 1 ? s[s.length - 1].t - s[0].t : 0;
  const dt = (i: number) => (i > 0 ? Math.min(5, s[i].t - s[i - 1].t) : 0);
  const cov = { idleS: 0, cruiseS: 0, accelEvents: 0, overrunS: 0 };
  for (let i = 0; i < s.length; i++) {
    if (st[i] === "idle") cov.idleS += dt(i);
    if (st[i] === "cruise") cov.cruiseS += dt(i);
    if (st[i] === "overrun") cov.overrunS += dt(i);
    if (st[i] === "accel" && (i === 0 || st[i - 1] !== "accel")) cov.accelEvents++;
  }
  const at = (state: RoadState) => s.filter((_, i) => st[i] === state);
  const accel = at("accel");
  const cruise = at("cruise");
  const moving = s.filter((x) => (x.v.speed ?? 0) >= 10);
  const sections: RoadSection[] = [];
  const noAccel = "لم تُسجَّل تسارعات قوية. أعد التجربة مع تسارع قوي مرة أو مرتين في طريق آمن.";

  // ---------- diesel ----------
  if (o.fuel === "diesel") {
    const railDev = accel.filter((x) => x.v.railCmd && x.v.railAct !== undefined).map((x) => (x.v.railCmd! - x.v.railAct!) / x.v.railCmd!);
    if (!railDev.length) sections.push(sec("rail", "unknown", accel.length ? "السيارة لا تعطي الضغط المطلوب/الفعلي عبر OBD." : noAccel));
    else {
      const m = mean(railDev)!;
      const worst = Math.max(...railDev);
      const over = Math.min(...railDev);
      if (over < -0.1) sections.push(sec("rail", "bad", `الضغط الفعلي أعلى من المطلوب بـ ${pct(-over)} أثناء التسارع: منظم الضغط/صمام الكمية لا يتحكم.`));
      else if (m > 0.1 || worst > 0.18) sections.push(sec("rail", "bad", `الضغط الفعلي أقل من المطلوب أثناء التسارع (متوسط ${pct(m)}، أقصى ${pct(worst)}): فلتر مازوت، أو مضخة تغذية، أو هواء في الدائرة، أو مضخة عالية، أو بخاخات تسرّب. ابدأ بالفلتر واختبار رجوع البخاخات.`));
      else if (m > 0.05) sections.push(sec("rail", "warn", `نقص خفيف في الضغط تحت الحمل (متوسط ${pct(m)}): راقب فلتر المازوت.`));
      else sections.push(sec("rail", "ok", `الضغط يتبع المطلوب تحت الحمل (فرق متوسط ${pct(Math.abs(m))}).`));
    }
    const boost = accel.filter((x) => x.v.boostCmd && x.v.boostAct !== undefined && x.v.boostCmd > 130);
    const bDev = boost.map((x) => (x.v.boostCmd! - x.v.boostAct!) / (x.v.boostCmd! - 100));
    if (!bDev.length) sections.push(sec("boost", "unknown", accel.length ? "لم يطلب الكمبيوتر ضغط تيربو كافيًا للحكم، أو السيارة لا تعطيه." : noAccel));
    else {
      const m = mean(bDev)!;
      if (m < -0.15) sections.push(sec("boost", "bad", `ضغط التيربو أعلى من المطلوب (${pct(-m)} من الضغط الإضافي): زعانف التيربو عالقة مغلقة أو صمام التحكم.`));
      else if (m > 0.25) sections.push(sec("boost", "bad", `التيربو لا يصل إلى الضغط المطلوب (ينقص ${pct(m)} من الضغط الإضافي): تسريب في خراطيم التيربو/الإنتركولر، أو زعانف عالقة مفتوحة، أو تيربو متآكل. افحص الخراطيم أولًا (اختبار دخان أو ضغط).`));
      else if (m > 0.12) sections.push(sec("boost", "warn", `نقص خفيف في ضغط التيربو (${pct(m)}): افحص الخراطيم والإنتركولر.`));
      else sections.push(sec("boost", "ok", "ضغط التيربو يصل إلى المطلوب تحت الحمل."));
    }
    const egr = moving.map((x) => x.v.egrError).filter((x): x is number => x !== undefined);
    if (egr.length >= 5) {
      const m = mean(egr.map(Math.abs))!;
      sections.push(m > 15 ? sec("egr", "bad", `صمام EGR لا يتبع الأمر أثناء السير (فرق متوسط ${Math.round(m)}%).`) : sec("egr", "ok", `صمام EGR يتبع الأمر (فرق ${Math.round(m)}%).`));
    }
    const dpfHigh = moving.filter((x) => (x.v.maf ?? 0) >= 35 || (x.v.load ?? 0) >= 60).map((x) => x.v.dpfDelta).filter((x): x is number => x !== undefined);
    if (dpfHigh.length >= 3) {
      const mx = Math.max(...dpfHigh);
      if (mx > 18) sections.push(sec("dpf", "bad", `فرق ضغط DPF مرتفع جدًا تحت الحمل (${r1(mx)} kPa): الفلتر مسدود.`));
      else if (mx < 0.3) sections.push(sec("dpf", "warn", "فرق ضغط DPF صفر تقريبًا حتى تحت الحمل: الفلتر ملغى أو خراطيم الحساس مفصولة."));
      else sections.push(sec("dpf", "ok", `فرق ضغط DPF طبيعي تحت الحمل (أقصى ${r1(mx)} kPa).`));
    }
  }

  // ---------- petrol ----------
  if (o.fuel === "gasoline") {
    const loaded = [...accel, ...cruise].filter((x) => x.v.stft1 !== undefined && x.v.ltft1 !== undefined);
    if (loaded.length >= 4) {
      const tot = mean(loaded.map((x) => x.v.stft1! + x.v.ltft1!))!;
      if (tot > 12) sections.push(sec("trims", "bad", `الخليط فقير تحت الحمل (تصحيح +${r1(tot)}%): إمداد الوقود لا يكفي (مضخة، فلتر، منظم) أو حساس الهواء يقرأ أقل.`));
      else if (tot < -12) sections.push(sec("trims", "bad", `الخليط غني تحت الحمل (${r1(tot)}%): بخاخ يسرّب، أو ضغط وقود مرتفع، أو حساس أكسجين.`));
      else if (Math.abs(tot) > 7) sections.push(sec("trims", "warn", `تصحيح الوقود مرتفع قليلًا تحت الحمل (${tot > 0 ? "+" : ""}${r1(tot)}%).`));
      else sections.push(sec("trims", "ok", `الخليط مضبوط تحت الحمل (${tot > 0 ? "+" : ""}${r1(tot)}%).`));
    } else sections.push(sec("trims", "unknown", "بيانات السير غير كافية."));
    const wot = accel.filter((x) => (x.v.throttle ?? 0) >= 80 && x.v.maf !== undefined && (x.v.rpm ?? 0) >= 3000);
    if (wot.length) {
      // air at full load, g/s per litre per 1000 rpm: ≈ 8 for a healthy naturally aspirated engine (VE ≈ 0.85)
      const k = mean(wot.map((x) => x.v.maf! / o.displacementL / (x.v.rpm! / 1000)))!;
      const ve = Math.round((k / 9.4) * 100);
      if (k < 5.5) sections.push(sec("maf", "warn", `هواء قليل عند الضغط الكامل (كفاءة حجمية حوالي ${ve}%): حساس MAF متسخ، أو فلتر هواء مسدود، أو العادم/المحفز مسدود.`));
      else sections.push(sec("maf", "ok", `كمية الهواء طبيعية عند الضغط الكامل (كفاءة حجمية حوالي ${ve}%).`));
    } else sections.push(sec("maf", "unknown", "لم يُسجَّل ضغط كامل على الدواسة فوق 3000 دورة."));
    const tim = accel.filter((x) => x.v.timing !== undefined && (x.v.load ?? 0) >= 60).map((x) => x.v.timing!);
    if (tim.length >= 3) {
      const m = mean(tim)!;
      sections.push(m < 4 ? sec("timing", "warn", `الكمبيوتر يؤخر الشرارة تحت الحمل (متوسط ${r1(m)}°): طرق (cliquetis) بسبب وقود رديء، أو كربون، أو حرارة، أو حساس الطرق.`) : sec("timing", "ok", `توقيت الشرارة طبيعي تحت الحمل (متوسط ${r1(m)}°).`));
    }
  }

  // ---------- clutch ----------
  if (o.manual) {
    const ev = clutchSlipEvents(s, st);
    if (!accel.length) sections.push(sec("clutch", "unknown", noAccel));
    else if (ev.length >= 2) sections.push(sec("clutch", "bad", `الدورات ترتفع والسرعة لا تتبعها أثناء التسارع (${ev.length} مرات، حتى ${pct(Math.max(...ev.map((e) => e.flare)))}): الكلتش ينزلق. يحتاج تبديل الكلتش (disque, mécanisme, butée).`));
    else if (ev.length === 1) sections.push(sec("clutch", "warn", "انزلاق خفيف مرة واحدة أثناء التسارع: أعد التجربة بتسارع قوي في غيار عالٍ (الرابع) للتأكد."));
    else sections.push(sec("clutch", "ok", "لا يوجد انزلاق: الدورات والسرعة تتبعان بعضهما أثناء التسارع."));
  }

  // ---------- cooling & charging ----------
  const temps = moving.map((x) => x.v.coolant).filter((x): x is number => x !== undefined);
  if (temps.length >= 5) {
    const mx = Math.max(...temps);
    const mn = mean(temps)!;
    if (mx >= 108) sections.push(sec("cooling", "bad", `الحرارة وصلت ${r1(mx)}°C أثناء السير: رادياتير مسدود من الداخل، أو مضخة ماء، أو نقص ماء، أو جوان رأس.`));
    else if (mx >= 103) sections.push(sec("cooling", "warn", `الحرارة مرتفعة أثناء السير (أقصى ${r1(mx)}°C).`));
    else if (mn < 75 && dur > 600) sections.push(sec("cooling", "warn", `الحرارة منخفضة أثناء السير (متوسط ${r1(mn)}°C): الثرموستات مفتوح.`));
    else sections.push(sec("cooling", "ok", `الحرارة مستقرة أثناء السير (متوسط ${r1(mn)}°C، أقصى ${r1(mx)}°C).`));
  }
  const volts = s.filter((x) => (x.v.rpm ?? 0) > 600).map((x) => x.v.moduleVoltage).filter((x): x is number => x !== undefined);
  if (volts.length >= 5) {
    const mn = Math.min(...volts);
    const mx = Math.max(...volts);
    if (mx > 15.2) sections.push(sec("charging", "bad", `جهد الشحن مرتفع (${r1(mx)} V): منظم الدينمو.`));
    else if (mn < 12.8) sections.push(sec("charging", "bad", `جهد الشحن نزل إلى ${r1(mn)} V أثناء السير: الدينمو لا يشحن بشكل كافٍ.`));
    else if (mn < 13.3) sections.push(sec("charging", "warn", `جهد الشحن على الحد الأدنى (${r1(mn)} V).`));
    else sections.push(sec("charging", "ok", `جهد الشحن ثابت (${r1(mn)}–${r1(mx)} V).`));
  }

  // ---------- consumption ----------
  const meter = new ConsumptionMeter(o.fuel);
  for (const x of s) meter.add(x.t * 1000, x.v);
  const consumption = meter.supported && meter.km >= 1 ? meter.result() : null;
  const expected = o.fuel === "diesel" ? 3.5 + 1.2 * o.displacementL : 4.5 + 1.6 * o.displacementL;
  if (consumption) {
    const ratio = consumption.l100 / expected;
    sections.push(
      sec("consumption", ratio > 1.6 ? "bad" : ratio > 1.3 ? "warn" : "ok", `${consumption.l100} ل/100 كم على ${consumption.km} كم (المتوقع حوالي ${r1(expected)}). ${ratio > 1.3 ? "مرتفع: راجع أسباب الخليط الغني أو الثرموستات أو الفرامل العالقة." : ""}`),
    );
  } else sections.push(sec("consumption", "unknown", meter.supported === false ? "السيارة لا تعطي استهلاك الوقود عبر OBD." : "المسافة أقل من 1 كم."));

  // ---------- marks: what was abnormal at that moment ----------
  const slipAll = clutchSlipEvents(s, st);
  const marks: RoadMark[] = (o.marks ?? []).map((t) => {
    const near = s.filter((x) => Math.abs(x.t - t) <= 3);
    const f: string[] = [];
    const v = near.length ? near[Math.floor(near.length / 2)].v : {};
    for (const x of near) {
      const w = x.v;
      if (w.railCmd && w.railAct !== undefined && (w.railCmd - w.railAct) / w.railCmd > 0.12) f.push(`ضغط الريل ناقص ${pct((w.railCmd - w.railAct) / w.railCmd)}`);
      if (w.boostCmd && w.boostAct !== undefined && w.boostCmd > 130 && (w.boostCmd - w.boostAct) / (w.boostCmd - 100) > 0.25) f.push(`ضغط التيربو ناقص`);
      if (w.stft1 !== undefined && Math.abs(w.stft1) > 15) f.push(`تصحيح قصير ${w.stft1 > 0 ? "+" : ""}${Math.round(w.stft1)}% (تقطيع وقود/هواء)`);
      if (w.timing !== undefined && (w.load ?? 0) > 50 && w.timing < 3) f.push("الشرارة متأخرة (طرق)");
      if (w.moduleVoltage !== undefined && w.moduleVoltage < 12.5) f.push(`هبوط الجهد ${r1(w.moduleVoltage)} V`);
      if (w.coolant !== undefined && w.coolant >= 105) f.push(`حرارة ${Math.round(w.coolant)}°C`);
    }
    if (o.manual && slipAll.some((e) => Math.abs(e.t - t) <= 6)) f.push("انزلاق الكلتش: الدورات ارتفعت والسرعة لم تتبعها");
    const values = [
      v.speed !== undefined && `${Math.round(v.speed)} km/h`,
      v.rpm !== undefined && `${Math.round(v.rpm)} rpm`,
      v.throttle !== undefined && `${Math.round(v.throttle)}%`,
      v.railCmd !== undefined && `rail ${Math.round(v.railAct ?? 0)}/${Math.round(v.railCmd)} bar`,
      v.boostCmd !== undefined && `turbo ${Math.round(v.boostAct ?? 0)}/${Math.round(v.boostCmd)} kPa`,
    ].filter(Boolean).join(" · ");
    return { t, findings: [...new Set(f)], values };
  });

  const order: Level[] = ["bad", "warn", "ok", "unknown"];
  sections.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  const lv: Level = sections.some((x) => x.level === "bad") ? "bad" : sections.some((x) => x.level === "warn") ? "warn" : sections.some((x) => x.level === "ok") ? "ok" : "unknown";
  const verdict = {
    bad: { level: lv, ar: "تجربة الطريق كشفت أعطالًا", fr: "L'essai routier révèle des défauts" },
    warn: { level: lv, ar: "تجربة الطريق: نقاط تحتاج فحصًا", fr: "Essai routier : points à contrôler" },
    ok: { level: lv, ar: "تجربة الطريق سليمة", fr: "Essai routier correct" },
    unknown: { level: lv, ar: "تجربة غير كافية", fr: "Essai insuffisant" },
  }[lv];

  return {
    durationS: Math.round(dur),
    km: Math.round(meter.km * 10) / 10,
    maxSpeed: Math.round(Math.max(0, ...s.map((x) => x.v.speed ?? 0))),
    coverage: { idleS: Math.round(cov.idleS), cruiseS: Math.round(cov.cruiseS), accelEvents: cov.accelEvents, overrunS: Math.round(cov.overrunS) },
    sections,
    marks,
    consumption,
    verdict,
  };
}

/** Steps the driver is guided through; each step completes itself when the data shows it was done. */
export const ROAD_STEPS: { id: string; ar: string; fr: string; done: (c: RoadResult["coverage"], speed: number) => boolean }[] = [
  { id: "warm", ar: "سُق بشكل عادي في المدينة حوالي دقيقتين", fr: "Roulez normalement en ville ~2 minutes", done: (c) => c.cruiseS + c.idleS >= 90 },
  { id: "accel1", ar: "في طريق آمن وفارغ: تسارع قوي من 50 إلى 90 كم/س (في الغيار الثالث أو الرابع)", fr: "Sur route sûre : forte accélération de 50 à 90 km/h (3e ou 4e)", done: (c) => c.accelEvents >= 1 },
  { id: "cruise", ar: "سرعة ثابتة بين 80 و100 كم/س لمدة دقيقتين", fr: "Vitesse stable 80–100 km/h pendant 2 minutes", done: (c) => c.cruiseS >= 150 },
  { id: "overrun", ar: "ارفع رجلك عن البنزين واترك السيارة تنزل وحدها", fr: "Relâchez l'accélérateur, laissez ralentir", done: (c) => c.overrunS >= 8 },
  { id: "idle", ar: "توقف واترك المحرك في الخمول دقيقة", fr: "Arrêtez-vous, moteur au ralenti 1 minute", done: (c) => c.idleS >= 120 },
  { id: "accel2", ar: "تسارع قوي ثانٍ للتأكيد (اختياري)", fr: "Deuxième forte accélération (facultatif)", done: (c) => c.accelEvents >= 2 },
];
