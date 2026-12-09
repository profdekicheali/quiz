/**
 * Guided cooling-system test: record coolant temperature from a cold start until the fan has cycled,
 * then judge thermostat, fan, radiator, water pump, temperature sensor and air/head-gasket signs
 * from the shape of the curve.
 */

export interface CoolSample {
  /** engine seconds since the start of the test */
  t: number;
  temp: number;
  rpm?: number;
  speed?: number;
  iat?: number;
  ac?: boolean;
}

export type Level = "ok" | "warn" | "bad" | "unknown";

export interface CoolItem {
  id: "thermostat" | "fan" | "radiator" | "pump" | "sensor" | "air";
  level: Level;
  ar: string;
  fr: string;
  detail: string;
}

export interface CoolingResult {
  durationS: number;
  startTemp: number;
  maxTemp: number;
  warmTo80S: number | null;
  thermostatOpenC: number | null;
  fanCycles: { onC: number; offC: number; dropPerMin: number }[];
  items: CoolItem[];
  verdict: { level: Level; ar: string; fr: string };
}

const NAMES: Record<CoolItem["id"], [string, string]> = {
  thermostat: ["الثرموستات", "Calorstat (thermostat)"],
  fan: ["مروحة الرادياتير", "Ventilateur de radiateur"],
  radiator: ["الرادياتير (المبرد)", "Radiateur"],
  pump: ["مضخة الماء", "Pompe à eau"],
  sensor: ["حساس حرارة المحرك", "Sonde de température moteur"],
  air: ["هواء في الدائرة / جوان الرأس", "Air dans le circuit / joint de culasse"],
};

const item = (id: CoolItem["id"], level: Level, detail: string): CoolItem => ({ id, level, ar: NAMES[id][0], fr: NAMES[id][1], detail });
const r1 = (n: number) => Math.round(n * 10) / 10;

export function analyzeCooling(samples: CoolSample[], opts: { coldStart: boolean }): CoolingResult {
  const s = samples.filter((x) => Number.isFinite(x.temp));
  const items: CoolItem[] = [];
  const empty: CoolingResult = { durationS: 0, startTemp: NaN, maxTemp: NaN, warmTo80S: null, thermostatOpenC: null, fanCycles: [], items: [], verdict: { level: "unknown", ar: "بيانات غير كافية", fr: "Données insuffisantes" } };
  if (s.length < 10) return empty;

  const t0 = s[0].t;
  const dur = s[s.length - 1].t - t0;
  const startTemp = s[0].temp;
  const maxTemp = Math.max(...s.map((x) => x.temp));
  const idle = (x: CoolSample) => (x.speed ?? 0) < 10;
  const warm = s.find((x) => x.temp >= 80);
  const warmTo80S = warm ? Math.round(warm.t - t0) : null;

  // rate of rise (°C/min) over a sliding 60 s window
  const rateAt = (i: number) => {
    const a = s[i];
    let j = i;
    while (j < s.length - 1 && s[j].t - a.t < 60) j++;
    const b = s[j];
    return b.t > a.t ? ((b.temp - a.temp) / (b.t - a.t)) * 60 : 0;
  };

  // ---- thermostat ----
  let thermostatOpenC: number | null = null;
  const early = s.findIndex((x) => x.temp >= Math.min(60, startTemp + 15));
  const warmRate = early >= 0 ? rateAt(early) : 0;
  if (maxTemp < 75) {
    if (dur >= 600) items.push(item("thermostat", "bad", `لم تتجاوز الحرارة ${r1(maxTemp)}°C بعد ${Math.round(dur / 60)} دقيقة: الثرموستات عالق مفتوحًا (الماء يمر للرادياتير من البداية).`));
    else items.push(item("thermostat", "unknown", `الاختبار قصير (${Math.round(dur / 60)} د). استمر حتى 10 دقائق على الأقل.`));
  } else {
    // opening = first point above 78 °C where the rise slows to under 40 % of the warm-up rate
    for (let i = s.findIndex((x) => x.temp >= 78); i >= 0 && i < s.length; i++) {
      if (warmRate > 0.5 && rateAt(i) < warmRate * 0.4) {
        thermostatOpenC = Math.round(s[i].temp);
        break;
      }
    }
    if (thermostatOpenC !== null && thermostatOpenC <= 99) items.push(item("thermostat", "ok", `يفتح عند حوالي ${thermostatOpenC}°C (يصل 80°C بعد ${warmTo80S !== null ? Math.round(warmTo80S / 60) : "—"} دقيقة).`));
    else if (maxTemp >= 100 && thermostatOpenC === null) items.push(item("thermostat", "warn", "الحرارة صعدت فوق 100°C دون أن تتباطأ: قد يكون الثرموستات لا يفتح (عالق مغلقًا). تحسس الخرطوم العلوي للرادياتير: إن بقي باردًا والمحرك ساخن فهو مغلق."));
    else items.push(item("thermostat", "unknown", "لم يظهر فتح الثرموستات بوضوح في المنحنى. استمر في الاختبار لمدة أطول."));
  }

  // ---- fan cycles at idle: a peak ≥ 93 °C followed by a drop of ≥ 2.5 °C ----
  const fanCycles: CoolingResult["fanCycles"] = [];
  for (let i = 1; i < s.length - 1; i++) {
    if (!idle(s[i]) || s[i].temp < 93) continue;
    if (s[i].temp < s[i - 1].temp || s[i].temp < s[i + 1].temp) continue; // local max
    let j = i;
    let low = s[i];
    while (j < s.length - 1 && s[j].t - s[i].t < 240 && idle(s[j])) {
      j++;
      if (s[j].temp < low.temp) low = s[j];
      if (s[j].temp > s[i].temp + 0.5) break;
    }
    if (s[i].temp - low.temp >= 2.5 && low.t > s[i].t) {
      fanCycles.push({ onC: Math.round(s[i].temp), offC: Math.round(low.temp), dropPerMin: r1(((s[i].temp - low.temp) / (low.t - s[i].t)) * 60) });
      i = s.indexOf(low);
    }
  }
  const idleMax = Math.max(...s.filter(idle).map((x) => x.temp));
  // plateau: hot and flat at idle for 4+ minutes with no fan cycle = fan running non-stop without bringing the temperature down
  let plateau: { mean: number; mins: number } | null = null;
  if (!fanCycles.length) {
    const hot = s.filter((x) => idle(x) && x.temp >= 95);
    if (hot.length >= 2) {
      const span = hot[hot.length - 1].t - hot[0].t;
      const temps = hot.map((x) => x.temp);
      if (span >= 240 && Math.max(...temps) - Math.min(...temps) <= 3 && Math.max(...temps) < 104)
        plateau = { mean: r1(temps.reduce((a, b) => a + b, 0) / temps.length), mins: Math.round(span / 60) };
    }
  }
  if (plateau) {
    items.push(item("fan", "ok", `المروحة تعمل غالبًا بدون توقف: الحرارة ثابتة حول ${plateau.mean}°C منذ ${plateau.mins} دقائق ولا تنزل.`));
    items.push(item("radiator", "warn", `الحرارة لا تنزل رغم تشغيل المروحة (ثابتة حول ${plateau.mean}°C): الرادياتير مسدود أو نقص ماء. افحص نظافة الزعانف وحرارة أسفل الرادياتير (يجب أن يكون دافئًا كله، لا باردًا في الأسفل).`));
  } else if (fanCycles.length) items.push(item("fan", "ok", `اشتغلت ${fanCycles.length} مرة (تبدأ عند حوالي ${fanCycles[0].onC}°C وتنزل الحرارة إلى ${fanCycles[0].offC}°C).`));
  else if (idleMax >= 104) items.push(item("fan", "bad", `الحرارة وصلت ${r1(idleMax)}°C في الخمول ولم تنزل: المروحة لا تشتغل. افحص الفيوز والريليه والمحرك الكهربائي للمروحة وحساس تشغيلها.`));
  else if (maxTemp >= 95) items.push(item("fan", "unknown", "لم نر المروحة تشتغل بعد. اترك المحرك في الخمول حتى تشتغل مرتين."));
  else items.push(item("fan", "unknown", "الحرارة لم تصل بعد لدرجة تشغيل المروحة."));

  // ---- radiator: how fast the fan brings the temperature down; idle vs driving ----
  const drive = s.filter((x) => (x.speed ?? 0) >= 30);
  const driveMean = drive.length >= 5 ? drive.reduce((a, x) => a + x.temp, 0) / drive.length : null;
  const slow = (fanCycles.length > 0 && fanCycles.every((c) => c.dropPerMin < 1.2)) || plateau !== null;
  const hotDriving = driveMean !== null && driveMean >= 100;
  if (slow && fanCycles.length) items.push(item("radiator", "warn", `المروحة تشتغل لكن الحرارة تنزل ببطء (${fanCycles[0].dropPerMin}°C/دقيقة): الرادياتير مسدود (من الخارج: أوساخ بين الزعانف، أو من الداخل: ترسبات) أو نقص ماء.`));
  if (hotDriving) {
    items.push(item("radiator", "bad", `الحرارة مرتفعة أثناء السير (متوسط ${r1(driveMean!)}°C) رغم هواء الطريق: الرادياتير مسدود من الداخل أو مضخة الماء ضعيفة.`));
    items.push(item("pump", "warn", "ارتفاع الحرارة أثناء السير قد يكون من ضعف مضخة الماء (ريش متآكلة) أو سير المضخة. تحسس الخرطوم العلوي: يجب أن يكون ساخنًا ومضغوطًا."));
  }
  if (!slow && !hotDriving) {
    if (fanCycles.length || driveMean !== null) items.push(item("radiator", "ok", fanCycles.length ? `الحرارة تنزل بسرعة عند تشغيل المروحة (${fanCycles[0].dropPerMin}°C/دقيقة).` : "الحرارة مستقرة أثناء السير."));
    else items.push(item("radiator", "unknown", "يحتاج دورة مروحة كاملة أو تجربة طريق للحكم."));
  }
  if (!hotDriving) items.push(item("pump", driveMean !== null ? "ok" : "unknown", driveMean !== null ? "الحرارة مستقرة أثناء السير." : "يُحكم عليها أفضل بتجربة طريق قصيرة."));

  // ---- sensor plausibility on a truly cold engine ----
  const iat0 = s.find((x) => x.iat !== undefined)?.iat;
  if (opts.coldStart && iat0 !== undefined) {
    const gap = Math.abs(startTemp - iat0);
    items.push(gap > 12 ? item("sensor", "warn", `المحرك بارد لكن حرارته (${r1(startTemp)}°C) بعيدة عن حرارة الهواء (${r1(iat0)}°C): حساس حرارة المحرك يقرأ خطأ. قارنه بمقياس حرارة بالأشعة.`) : item("sensor", "ok", `منطقي: ${r1(startTemp)}°C والهواء ${r1(iat0)}°C والمحرك بارد.`));
  } else items.push(item("sensor", "unknown", "يُحكم عليه عندما يكون المحرك باردًا تمامًا (متوقف 4 ساعات على الأقل)."));

  // ---- erratic jumps ----
  let jumps = 0;
  for (let i = 1; i < s.length; i++) if (Math.abs(s[i].temp - s[i - 1].temp) >= 6 && s[i].t - s[i - 1].t <= 3) jumps++;
  items.push(
    jumps >= 2
      ? item("air", "warn", `قفزات مفاجئة في الحرارة (${jumps} مرات): هواء في دائرة التبريد، أو غازات الاحتراق تدخل الماء (جوان رأس)، أو حساس/فيش يقطع. افحص فقاعات في خزان الماء واختبار CO2.`)
      : item("air", "ok", "منحنى الحرارة منتظم بدون قفزات."),
  );

  // ---- overall ----
  if (maxTemp >= 108) items.unshift(item("radiator", "bad", `الحرارة وصلت ${r1(maxTemp)}°C: خطر على جوان الرأس. أوقف الاختبار وافحص الماء والمروحة.`));
  const order: Level[] = ["bad", "warn", "unknown", "ok"];
  const dedup = new Map<string, CoolItem>();
  for (const it of items) {
    const prev = dedup.get(it.id);
    if (!prev || order.indexOf(it.level) < order.indexOf(prev.level)) dedup.set(it.id, it);
  }
  const final = [...dedup.values()];
  const worst = final.some((x) => x.level === "bad") ? "bad" : final.some((x) => x.level === "warn") ? "warn" : final.every((x) => x.level === "unknown") ? "unknown" : "ok";
  const verdict = {
    bad: { level: "bad" as Level, ar: "نظام التبريد فيه عطل", fr: "Défaut du circuit de refroidissement" },
    warn: { level: "warn" as Level, ar: "نظام التبريد يحتاج فحصًا", fr: "Refroidissement à contrôler" },
    ok: { level: "ok" as Level, ar: "نظام التبريد سليم", fr: "Refroidissement correct" },
    unknown: { level: "unknown" as Level, ar: "الاختبار غير مكتمل", fr: "Test incomplet" },
  }[worst];

  return { durationS: Math.round(dur), startTemp: r1(startTemp), maxTemp: r1(maxTemp), warmTo80S, thermostatOpenC, fanCycles, items: final, verdict };
}
