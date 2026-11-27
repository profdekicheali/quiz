/**
 * Diesel "requested vs actual" analysis. The engine ECU reports what it asks for and what it gets
 * for rail pressure, boost and EGR; the size and the shape of the gap (idle vs load) points at the part.
 */
import type { Evidence, Finding, Sample } from "./types";

type Add = (cause: string, lr: number, text: string, source: Evidence["source"]) => void;

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const pct = (x: number) => `${Math.round(x * 100)}%`;

function deviation(samples: Sample[], cmdKey: "railCmd" | "boostCmd", actKey: "railAct" | "boostAct") {
  return mean(
    samples
      .filter((s) => s.v[cmdKey] !== undefined && s.v[actKey] !== undefined && (s.v[cmdKey] as number) > 0)
      .map((s) => ((s.v[cmdKey] as number) - (s.v[actKey] as number)) / (s.v[cmdKey] as number)),
  );
}

export interface DieselStats {
  railDevIdle: number | null;
  railDevHigh: number | null;
  boostDevHigh: number | null;
  egrErrAbs: number | null;
  dpfIdle: number | null;
  dpfHigh: number | null;
}

export function dieselStats(samples: Sample[]): DieselStats {
  const running = samples.filter((s) => (s.v.rpm ?? 0) > 500);
  const idle = running.filter((s) => (s.v.rpm ?? 0) < 1200);
  const high = running.filter((s) => (s.v.rpm ?? 0) >= 1900);
  const egr = running.map((s) => s.v.egrError).filter((x): x is number => x !== undefined);
  const dpf = (arr: Sample[]) => mean(arr.map((s) => s.v.dpfDelta).filter((x): x is number => x !== undefined));
  return {
    railDevIdle: deviation(idle, "railCmd", "railAct"),
    railDevHigh: deviation(high, "railCmd", "railAct"),
    boostDevHigh: deviation(high, "boostCmd", "boostAct"),
    egrErrAbs: mean(egr.map(Math.abs)),
    dpfIdle: dpf(idle),
    dpfHigh: dpf(high),
  };
}

export function dieselEvidence(samples: Sample[], codes: string[], add: Add, findings: Finding[]): DieselStats {
  const st = dieselStats(samples);
  const has = (re: RegExp) => codes.some((c) => re.test(c));

  // ---- rail pressure ----
  const { railDevIdle: ri, railDevHigh: rh } = st;
  if (ri !== null || rh !== null) {
    const worst = Math.max(ri ?? 0, rh ?? 0);
    const over = Math.min(ri ?? 0, rh ?? 0);
    findings.push({
      status: worst > 0.1 || over < -0.1 ? "bad" : worst > 0.05 ? "warn" : "ok",
      title: "ضغط الريل: المطلوب مقابل الفعلي",
      detail: `النقص في الخمول ${ri === null ? "—" : pct(ri)}، وعند 2500 دورة ${rh === null ? "—" : pct(rh)}`,
      early: worst > 0.05 && worst <= 0.1 && !has(/^P008[78]/),
    });
    if (rh !== null && rh > 0.1) {
      if ((ri ?? 0) < 0.05) {
        const t = `الضغط طبيعي في الخمول (${pct(ri ?? 0)}) لكنه ينقص ${pct(rh)} عند زيادة الطلب: الإمداد لا يكفي (فلتر، تغذية، هواء في الدائرة، أو مضخة عالية).`;
        add("diesel_filter", 3, t, "live");
        add("lp_pump", 2.2, t, "live");
        add("fuel_air_ingress", 1.8, t, "live");
        add("hp_pump", 1.6, t, "live");
        add("injector_leakoff", 0.7, "البخاخات المسرّبة تُسقط الضغط في الخمول أيضًا، وهنا الخمول طبيعي.", "live");
        add("rail_regulator", 0.8, "المنظم المعطوب يظهر عادة في الخمول أيضًا.", "live");
      } else {
        const t = `الضغط ناقص في الخمول (${pct(ri ?? 0)}) وتحت الحمل (${pct(rh)}): تسريب داخلي (بخاخات/منظم) أو مضخة ضعيفة.`;
        add("injector_leakoff", 2.8, t, "live");
        add("rail_regulator", 2.2, t, "live");
        add("hp_pump", 1.6, t, "live");
      }
    } else if (ri !== null && ri > 0.1) {
      add("injector_leakoff", 2.8, `الضغط ناقص في الخمول (${pct(ri)}): البخاخات المسرّبة تظهر أوضح في الخمول.`, "live");
      add("rail_regulator", 2, "نقص الضغط في الخمول.", "live");
    } else if (over < -0.1) {
      add("rail_regulator", 4, `الضغط الفعلي أعلى من المطلوب بـ ${pct(-over)}: المنظم/صمام الكمية لا يتحكم.`, "live");
    } else if (worst <= 0.05) {
      for (const c of ["diesel_filter", "lp_pump", "hp_pump", "rail_regulator", "injector_leakoff", "fuel_air_ingress"]) add(c, 0.45, "ضغط الريل يتبع المطلوب بدقة.", "live");
    }
  }

  // ---- boost ----
  const bh = st.boostDevHigh;
  if (bh !== null) {
    findings.push({
      status: Math.abs(bh) > 0.12 ? "bad" : Math.abs(bh) > 0.07 ? "warn" : "ok",
      title: "ضغط التيربو: المطلوب مقابل الفعلي",
      detail: bh >= 0 ? `الفعلي أقل من المطلوب بـ ${pct(bh)} تحت الحمل` : `الفعلي أعلى من المطلوب بـ ${pct(-bh)}`,
    });
    if (bh > 0.12) {
      const t = `ضغط التيربو الفعلي أقل من المطلوب بـ ${pct(bh)}.`;
      add("boost_leak", 3, t, "live");
      add("vgt_stuck", 2.2, t, "live");
      add("turbo_worn", 1.7, t, "live");
      add("boost_sensor", 1.2, t, "live");
    } else if (bh < -0.1) {
      add("vgt_stuck", 4, `ضغط زائد عن المطلوب بـ ${pct(-bh)}: زعانف التيربو عالقة مغلقة غالبًا.`, "live");
    } else if (Math.abs(bh) < 0.06) {
      for (const c of ["boost_leak", "vgt_stuck", "turbo_worn"]) add(c, 0.45, "ضغط التيربو يتبع المطلوب.", "live");
    }
  } else if (has(/^P0299|^P0234/)) {
    findings.push({ status: "info", title: "قيم التيربو المطلوبة/الفعلية غير متاحة عبر OBD", detail: "أجرِ تجربة طريق مع قراءة ضغط التيربو من كمبيوتر المحرك، أو استعمل المساعد الذكي ليطلب القياسات المناسبة." });
  }

  // ---- EGR ----
  if (st.egrErrAbs !== null) {
    const bad = st.egrErrAbs > 15;
    findings.push({ status: bad ? "bad" : "ok", title: "صمام EGR: الموضع المطلوب مقابل الفعلي", detail: `متوسط الفرق ${Math.round(st.egrErrAbs)}% ${bad ? "← الصمام لا يتبع الأمر (عالق/متسخ)" : ""}` });
    if (bad) add("egr_diesel", 4, `فرق كبير بين فتحة EGR المطلوبة والفعلية (${Math.round(st.egrErrAbs)}%).`, "live");
    else add("egr_diesel", 0.5, "صمام EGR يتبع الأمر.", "live");
  }

  // ---- DPF ----
  if (st.dpfIdle !== null || st.dpfHigh !== null) {
    const clogged = (st.dpfIdle ?? 0) > 2 || (st.dpfHigh ?? 0) > 10;
    findings.push({
      status: clogged ? "bad" : "ok",
      title: "فرق ضغط فلتر DPF",
      detail: `الخمول ${st.dpfIdle?.toFixed(1) ?? "—"} kPa، عند 2500 دورة ${st.dpfHigh?.toFixed(1) ?? "—"} kPa ${clogged ? "← مرتفع: الفلتر مسدود" : ""}`,
    });
    if (clogged) add("dpf_clogged", 4, "فرق ضغط DPF مرتفع.", "live");
  }
  return st;
}
