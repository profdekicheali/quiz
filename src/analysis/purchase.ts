/**
 * Pre-purchase inspection ("buy / sell" report): overall condition, real mileage, estimated remaining
 * engine life and a buy recommendation, from the full diagnosis plus the mechanic's visual checklist.
 * All figures are estimates and are presented as such.
 */
import type { SavedReport } from "../storage";
import { CAUSE_FR } from "../i18n/fr";
import { summarizeBody, type BodyMap } from "./body";
import type { CoolingResult } from "./coolingTest";
import type { RoadResult } from "./roadTest";

export type CheckValue = "good" | "fair" | "bad" | "unknown";

export interface CheckItem {
  id: string;
  ar: string;
  fr: string;
  /** multiplier applied to engine life when bad */
  engine?: number;
  /** recommendation penalty when bad (fair = a quarter) */
  weight?: number;
  /** normal wear part on a used car: counts for negotiation more than for the verdict */
  wear?: boolean;
}

export const CHECK_SECTIONS: { id: string; ar: string; fr: string; items: CheckItem[] }[] = [
  {
    id: "engine", ar: "المحرك", fr: "Moteur",
    items: [
      { id: "noise", ar: "صوت المحرك (طقطقة، صفير، رجفة)", fr: "Bruit moteur (claquement, sifflement, vibrations)", engine: 0.75, weight: 9 },
      { id: "cold_start", ar: "التشغيل على البارد", fr: "Démarrage à froid", engine: 0.9, weight: 5 },
      { id: "smoke", ar: "الدخان عند التشغيل والتسارع", fr: "Fumée au démarrage et à l'accélération", engine: 0.8, weight: 8 },
      { id: "oil", ar: "حالة الزيت (لون، مستوى، مايونيز تحت الغطاء)", fr: "État de l'huile (couleur, niveau, mayonnaise)", engine: 0.8, weight: 8 },
      { id: "leaks", ar: "تسريبات زيت تحت المحرك", fr: "Fuites d'huile sous le moteur", engine: 0.9, weight: 5 },
      { id: "mounts", ar: "كراسي المحرك (supports moteur)", fr: "Supports moteur", weight: 3 },
      { id: "timing_service", ar: "سير أو سلسلة التوقيت (آخر تغيير معروف؟)", fr: "Courroie / chaîne de distribution (dernier remplacement)", weight: 5 , wear: true },
    ],
  },
  {
    id: "cooling", ar: "التبريد", fr: "Refroidissement",
    items: [
      { id: "coolant_state", ar: "سائل التبريد (اللون، آثار زيت، فقاعات)", fr: "Liquide de refroidissement (couleur, traces d'huile, bulles)", engine: 0.8, weight: 8 },
      { id: "cooling_fan", ar: "مروحة الرادياتير تشتغل", fr: "Le ventilateur se déclenche", weight: 4 },
      { id: "hoses", ar: "خراطيم الماء والرادياتير", fr: "Durites et radiateur", weight: 3 },
    ],
  },
  {
    id: "transmission", ar: "ناقل الحركة", fr: "Transmission",
    items: [
      { id: "gearbox", ar: "النقلات (سهولة، صوت، تقطيع)", fr: "Passage des vitesses (dureté, bruit, à-coups)", weight: 9 },
      { id: "clutch", ar: "الكلتش (انزلاق، ثقل، صوت الرولمان)", fr: "Embrayage (patinage, dureté, butée)", weight: 6 , wear: true },
      { id: "cv_joints", ar: "الكاردانات (طقطقة عند الدوران)", fr: "Cardans (claquement en braquage)", weight: 4 },
    ],
  },
  {
    id: "suspension", ar: "السيسبونسيو والتوجيه", fr: "Suspension et direction",
    items: [
      { id: "shocks", ar: "الأمورتيسورات (amortisseurs)", fr: "Amortisseurs", weight: 4 , wear: true },
      { id: "silentblocs", ar: "السيلونبلوك والكاوتشوك (silentblocs)", fr: "Silentblocs", weight: 3 , wear: true },
      { id: "ball_joints", ar: "الروتيلات والبيليتات (rotules, biellettes)", fr: "Rotules et biellettes", weight: 4 },
      { id: "steering", ar: "التوجيه (لعب، صوت، ثقل، الكريمايير)", fr: "Direction (jeu, bruit, crémaillère)", weight: 5 },
      { id: "wheel_bearings", ar: "الرولمان (صوت في السرعة)", fr: "Roulements de roue", weight: 3 , wear: true },
      { id: "alignment", ar: "البارالليزم (السيارة تميل لجهة)", fr: "Parallélisme (le véhicule tire)", weight: 2 },
    ],
  },
  {
    id: "brakes", ar: "الفرامل والإطارات", fr: "Freins et pneus",
    items: [
      { id: "pads_discs", ar: "الفحمات والديسك (plaquettes, disques)", fr: "Plaquettes et disques", weight: 3 , wear: true },
      { id: "brake_test", ar: "الفرامل في التجربة (رجفة، ميلان)", fr: "Freinage à l'essai (vibrations, tirage)", weight: 5 },
      { id: "handbrake", ar: "فرامل اليد", fr: "Frein à main", weight: 2 },
      { id: "tyres", ar: "الإطارات (التآكل، العمر)", fr: "Pneus (usure, âge)", weight: 2 , wear: true },
    ],
  },
  {
    id: "electrical", ar: "الكهرباء والراحة", fr: "Électricité et confort",
    items: [
      { id: "dash_lights", ar: "لمبات التحذير في العدادات", fr: "Voyants au tableau de bord", weight: 5 },
      { id: "ac", ar: "المكيف (climatisation)", fr: "Climatisation", weight: 3 },
      { id: "lights", ar: "الأضواء", fr: "Éclairage", weight: 1 },
      { id: "electric", ar: "الزجاج الكهربائي والأقفال والمرايا", fr: "Lève-vitres, verrouillage, rétroviseurs", weight: 2 },
    ],
  },
  {
    id: "exhaust", ar: "العادم", fr: "Échappement",
    items: [
      { id: "exhaust", ar: "العادم (تسريب، صوت، صدأ)", fr: "Échappement (fuite, bruit, rouille)", weight: 3 },
      { id: "fuel_leak", ar: "تسريب أو رائحة وقود", fr: "Fuite ou odeur de carburant", weight: 6 },
    ],
  },
  {
    id: "body", ar: "الهيكل والداخل", fr: "Carrosserie et intérieur",
    items: [
      { id: "body", ar: "الهيكل والصدمات (آثار حادث)", fr: "Carrosserie (traces d'accident)", weight: 6 },
      { id: "rust", ar: "الصدأ (الأرضية، الأبواب، الشاصي)", fr: "Rouille (plancher, portes, châssis)", weight: 6 },
      { id: "glass", ar: "الزجاج الأمامي (شقوق)", fr: "Pare-brise (fissures)", weight: 2 },
      { id: "interior", ar: "الداخل والمقاعد (تآكل يدل على كيلومتراج)", fr: "Intérieur et sièges (usure révélatrice du km)", weight: 3 },
    ],
  },
  {
    id: "road", ar: "تجربة الطريق", fr: "Essai routier",
    items: [
      { id: "power", ar: "العزم والسحب", fr: "Puissance / reprises", engine: 0.9, weight: 5 },
      { id: "vibration", ar: "رجفة في السرعة العالية", fr: "Vibrations à vitesse élevée", weight: 3 },
      { id: "road_noise", ar: "أصوات أثناء السير (طقطقة، صفير)", fr: "Bruits en roulant", weight: 3 },
    ],
  },
];

export const CHECKLIST: CheckItem[] = CHECK_SECTIONS.flatMap((s) => s.items);

/** Rough replacement cost of wear parts (USD, parts + labour, independent shop). */
const WEAR_COST: Record<string, [number, number]> = {
  shocks: [120, 300],
  silentblocs: [60, 200],
  pads_discs: [60, 200],
  tyres: [150, 400],
  clutch: [250, 600],
  timing_service: [150, 450],
  wheel_bearings: [60, 160],
};

/** What the owner says about consumption (asked by the mechanic). */
export interface Consumption {
  /** litres of oil added per 1000 km */
  oilPer1000?: number;
  coolant?: "none" | "some" | "often";
  /** owner-declared mixed fuel consumption, L/100 km */
  fuelL100?: number;
  /** measured by the scanner during a road test */
  measured?: { l100: number; km: number; liters: number; seconds: number };
}

export interface ConsumptionVerdict {
  level: "ok" | "warn" | "bad" | "unknown";
  ar: string;
  fr: string;
  detail?: string;
}

export interface PurchaseInput {
  checklist: Record<string, CheckValue>;
  notes?: string;
  body?: BodyMap;
  /** VIN written on the carte grise */
  cgVin?: string;
  consumption?: Consumption;
  cooling?: CoolingResult | null;
  road?: RoadResult | null;
}

export interface PurchaseResult {
  recommendation: number;
  verdict: { level: "buy" | "negotiate" | "avoid"; ar: string; fr: string };
  realKm: number | null;
  displayedKm: number | null;
  mileageTrust: { level: "ok" | "warn" | "bad" | "unknown"; ar: string; fr: string };
  year: number | null;
  ageYears: number | null;
  kmPerYear: number | null;
  engineLife: { baseKm: number; expectedKm: number; remainingKm: number | null; usedPct: number | null; factors: { ar: string; fr: string; k: number }[] };
  scores: { id: string; ar: string; fr: string; score: number }[];
  positives: { ar: string; fr: string }[];
  negatives: { ar: string; fr: string }[];
  repairs: { ar: string; fr: string; cost: [number, number] }[];
  repairTotal: [number, number];
  consumption: {
    oil: ConsumptionVerdict;
    coolant: ConsumptionVerdict;
    fuel: ConsumptionVerdict & { declared?: number; measured?: number; expected: number; idleLh: number | null; idleExpected: number };
  };
}

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const has = (codes: string[], re: RegExp) => codes.some((c) => re.test(c));

export function analyzePurchase(rep: SavedReport, input: PurchaseInput): PurchaseResult {
  const { scan, result, full, mileage, factory } = rep;
  const codes = result.dtcs.map((d) => d.code);
  const prob = (id: string) => result.causes.find((c) => c.id === id)?.probability ?? 0;
  const ck = input.checklist;
  const positives: PurchaseResult["positives"] = [];
  const negatives: PurchaseResult["negatives"] = [];

  // ---- mileage ----
  const displayedKm = mileage?.displayedKm ?? null;
  const realKm = mileage?.estimatedRealKm ?? displayedKm;
  const year = full?.year ?? null;
  const now = new Date(scan.date).getFullYear();
  const ageYears = year ? Math.max(0.5, now - year + 0.5) : null;
  const kmPerYear = realKm && ageYears ? Math.round(realKm / ageYears) : null;
  let mileageTrust: PurchaseResult["mileageTrust"];
  switch (mileage?.status) {
    case "rolled_back":
      mileageTrust = { level: "bad", ar: "العداد مُرجَع", fr: "Compteur trafiqué" };
      negatives.push({ ar: `العداد مُرجَع: المعروض ${fmtAr(displayedKm)} والحقيقي حوالي ${fmtAr(realKm)}`, fr: `Compteur trafiqué : affiché ${fmt(displayedKm)}, réel ≈ ${fmt(realKm)}` });
      break;
    case "suspicious":
      mileageTrust = { level: "warn", ar: "الكيلومتراج مشبوه", fr: "Kilométrage suspect" };
      negatives.push({ ar: "الكيلومتراج غير متسق بين العقول", fr: "Kilométrage incohérent entre calculateurs" });
      break;
    case "consistent":
      mileageTrust = { level: "ok", ar: "الكيلومتراج متسق", fr: "Kilométrage cohérent" };
      positives.push({ ar: "الكيلومتراج متطابق في كل العقول", fr: "Kilométrage cohérent dans tous les calculateurs" });
      break;
    default:
      mileageTrust = { level: "unknown", ar: "لم يُتحقق منه", fr: "Non vérifié" };
  }
  if (kmPerYear !== null && ageYears !== null && ageYears > 4 && kmPerYear < 6000 && mileage?.status !== "consistent") {
    negatives.push({ ar: `معدل منخفض جدًا (${fmtAr(kmPerYear)}/سنة) لسيارة عمرها ${Math.round(ageYears)} سنة: تحقق من تآكل المقود والدواسات والمقاعد`, fr: `Moyenne très basse (${fmt(kmPerYear)}/an) : vérifiez l'usure volant, pédales, sièges` });
  }

  // ---- engine life (generic, hypothetical) ----
  const disp = scan.vehicle.displacementL;
  const baseKm = scan.vehicle.fuel === "diesel" ? 400000 : disp < 1.4 ? 250000 : 300000;
  const factors: PurchaseResult["engineLife"]["factors"] = [];
  const f = (cond: boolean, k: number, ar: string, fr: string) => cond && factors.push({ ar, fr, k });
  f(prob("low_compression") > 0.3, 0.6, "علامات ضغط أسطوانات منخفض", "Signes de compression faible");
  f(has(codes, /^P0524|^P0520/), 0.5, "ضغط زيت منخفض", "Pression d'huile basse");
  f(has(codes, /^P001[6-9]/) || prob("timing_chain") > 0.3, 0.85, "انحراف التوقيت / سلسلة", "Calage / chaîne de distribution");
  f(has(codes, /^P0217/) || result.findings.some((x) => x.status === "bad" && /حرارة/.test(x.title)), 0.75, "ارتفاع حرارة المحرك", "Surchauffe moteur");
  f(scan.symptoms.includes("blue_smoke"), 0.7, "دخان أزرق (حرق زيت)", "Fumée bleue (consommation d'huile)");
  f(scan.symptoms.includes("white_smoke"), 0.8, "دخان أبيض كثيف", "Fumée blanche épaisse");
  f(prob("injector_leakoff") > 0.3, 0.95, "بخاخات تسرّب", "Injecteurs qui fuient");
  f(prob("turbo_worn") > 0.3, 0.95, "تيربو متآكل", "Turbo usé");
  // ---- consumption (owner's answers + idle measurement) ----
  const cons = input.consumption ?? {};
  let consPenalty = 0;
  let oil: ConsumptionVerdict = { level: "unknown", ar: "لم يُسأل", fr: "Non renseigné" };
  if (cons.oilPer1000 !== undefined && !Number.isNaN(cons.oilPer1000)) {
    const v = cons.oilPer1000;
    if (v > 0.5) {
      oil = { level: "bad", ar: `يستهلك الزيت بكثرة (${v} لتر/1000 كم)`, fr: `Forte consommation d'huile (${v} L/1000 km)`, detail: "حلقات أو صمامات أو تيربو أو PCV. افحص الدخان الأزرق والبواجي واختبار الضغط." };
      factors.push({ ar: "استهلاك زيت كبير", fr: "Forte consommation d'huile", k: 0.7 });
      consPenalty += 12;
    } else if (v > 0.25) {
      oil = { level: "warn", ar: `استهلاك زيت ملحوظ (${v} لتر/1000 كم)`, fr: `Consommation d'huile notable (${v} L/1000 km)` };
      factors.push({ ar: "استهلاك زيت ملحوظ", fr: "Consommation d'huile notable", k: 0.88 });
      consPenalty += 4;
    } else oil = { level: "ok", ar: `استهلاك الزيت طبيعي (${v} لتر/1000 كم)`, fr: `Consommation d'huile normale (${v} L/1000 km)` };
  }
  const oilCodes = codes.filter((c) => /^P052[0-4]|^P250[AF]|^P0298|^P06D[DE]/.test(c));
  if (oilCodes.length) {
    const low = oilCodes.some((c) => /^P0524|^P250F/.test(c));
    if (oil.level !== "bad")
      oil = {
        level: low ? "bad" : "warn",
        ar: low ? `كمبيوتر السيارة سجّل نقص زيت أو ضغط زيت منخفض (${oilCodes.join("، ")})` : `أكواد متعلقة بالزيت (${oilCodes.join("، ")})`,
        fr: low ? `Le calculateur a enregistré un manque d'huile (${oilCodes.join(", ")})` : `Codes liés à l'huile (${oilCodes.join(", ")})`,
        detail: "افحص المستوى والتسريبات، واسأل صاحبها كم يضيف من الزيت.",
      };
    if (low) consPenalty += 8;
  }
  let coolant: ConsumptionVerdict = { level: "unknown", ar: "لم يُسأل", fr: "Non renseigné" };
  if (cons.coolant === "often") {
    const gasket = scan.symptoms.includes("white_smoke") || ck.oil === "bad" || ck.coolant_state === "bad";
    coolant = {
      level: "bad",
      ar: gasket ? "نقص الماء متكرر مع علامات جوان رأس" : "نقص الماء متكرر",
      fr: gasket ? "Perte de liquide fréquente + signes de joint de culasse" : "Perte de liquide fréquente",
      detail: "ابحث عن تسريب خارجي أولًا (خراطيم، رادياتير، مضخة ماء). إن لم يوجد: اختبار CO2 في خزان الماء واختبار ضغط التبريد لكشف جوان الرأس.",
    };
    factors.push({ ar: "نقص ماء متكرر", fr: "Perte de liquide de refroidissement", k: gasket ? 0.6 : 0.8 });
    consPenalty += gasket ? 20 : 10;
  } else if (cons.coolant === "some") {
    coolant = { level: "warn", ar: "نقص ماء أحيانًا", fr: "Perte de liquide occasionnelle", detail: "افحص الخراطيم وغطاء الخزان، وراقب المستوى بعد أسبوع." };
    factors.push({ ar: "نقص ماء أحيانًا", fr: "Perte de liquide occasionnelle", k: 0.93 });
    consPenalty += 4;
  } else if (cons.coolant === "none") coolant = { level: "ok", ar: "لا يوجد نقص في الماء", fr: "Pas de perte de liquide" };

  const diesel = scan.vehicle.fuel === "diesel";
  const expectedL100 = Math.round((diesel ? 3.5 + 1.2 * disp : 4.5 + 1.6 * disp) * 10) / 10;
  const idleExpected = Math.round((diesel ? 0.25 * disp + 0.2 : 0.35 * disp + 0.25) * 100) / 100;
  const idleSamples = scan.samples.filter((x) => (x.v.rpm ?? 0) > 400 && (x.v.rpm ?? 0) < 1200);
  const rates = idleSamples
    .map((x) => (x.v.fuelRate !== undefined ? x.v.fuelRate : !diesel && x.v.maf !== undefined ? (x.v.maf * 3600) / (14.7 * 745) : undefined))
    .filter((v): v is number => v !== undefined);
  const idleLh = rates.length ? Math.round((rates.reduce((a2, b2) => a2 + b2, 0) / rates.length) * 100) / 100 : null;
  let fuel: PurchaseResult["consumption"]["fuel"] = { level: "unknown", ar: "لم يُقَس", fr: "Non mesuré", expected: expectedL100, idleLh, idleExpected, declared: cons.fuelL100, measured: cons.measured?.l100 };
  const fuelReasons = result.causes.filter((c) => ["injector_leak", "o2_upstream", "thermostat", "ect_sensor", "evap_purge", "injector_leakoff", "dpf_clogged", "maf_dirty"].includes(c.id) && c.probability > 0.3).map((c) => c.name);
  const ratioIdle = idleLh !== null ? idleLh / idleExpected : null;
  // a real road-test measurement beats the owner's word
  const ratioMeas = cons.measured && cons.measured.km >= 1 ? cons.measured.l100 / expectedL100 : null;
  const ratioDecl = ratioMeas === null && cons.fuelL100 ? cons.fuelL100 / expectedL100 : null;
  const worst = Math.max(ratioIdle ?? 0, ratioDecl ?? 0, ratioMeas ?? 0);
  if (ratioIdle !== null || ratioDecl !== null || ratioMeas !== null) {
    const parts = [
      ratioMeas !== null && `المقاس في تجربة الطريق ${cons.measured!.l100} ل/100 كم على ${cons.measured!.km} كم (المتوقع حوالي ${expectedL100})`,
      ratioDecl !== null && `يقول صاحبها ${cons.fuelL100} ل/100 كم (المتوقع حوالي ${expectedL100})`,
      idleLh !== null && `المقاس في الخمول ${idleLh} ل/ساعة (المتوقع حوالي ${idleExpected})`,
    ].filter(Boolean).join("، ");
    const why = fuelReasons.length ? ` أسباب محتملة من الفحص: ${fuelReasons.join("، ")}.` : "";
    if (worst > 1.6) {
      fuel = { ...fuel, level: "bad", ar: "استهلاك وقود مرتفع جدًا", fr: "Consommation de carburant très élevée", detail: parts + "." + why };
      consPenalty += 6;
    } else if (worst > 1.3) {
      fuel = { ...fuel, level: "warn", ar: "استهلاك وقود أعلى من المعتاد", fr: "Consommation de carburant élevée", detail: parts + "." + why };
      consPenalty += 3;
    } else fuel = { ...fuel, level: "ok", ar: "استهلاك الوقود طبيعي", fr: "Consommation de carburant normale", detail: parts + "." };
  }

  // ---- guided cooling test ----
  const cool = input.cooling;
  if (cool && cool.verdict.level !== "unknown") {
    for (const it of cool.items) {
      if (it.level === "bad") consPenalty += 8;
      else if (it.level === "warn") consPenalty += 3;
    }
    if (cool.maxTemp >= 105) factors.push({ ar: `ارتفاع حرارة في اختبار التبريد (${cool.maxTemp}°C)`, fr: `Surchauffe au test (${cool.maxTemp} °C)`, k: 0.85 });
    if (cool.items.some((x) => x.id === "air" && x.level === "warn")) factors.push({ ar: "علامات هواء/جوان رأس في اختبار التبريد", fr: "Signes air / joint de culasse au test", k: 0.85 });
  }

  // ---- full road test ----
  const road = input.road;
  const roadIssues = road ? road.sections.filter((x) => (x.level === "bad" || x.level === "warn") && x.id !== "consumption") : [];
  for (const x of roadIssues) consPenalty += x.level === "bad" ? (x.id === "clutch" ? 5 : 7) : 2;

  for (const c of CHECKLIST) if (c.engine && ck[c.id] === "bad") factors.push({ ar: c.ar, fr: c.fr, k: c.engine });
  for (const c of CHECKLIST) if (c.engine && ck[c.id] === "fair") factors.push({ ar: c.ar + " (متوسط)", fr: c.fr + " (moyen)", k: 1 - (1 - c.engine) / 2 });
  const expectedKm = Math.round(factors.reduce((a, x) => a * x.k, baseKm) / 1000) * 1000;
  const remainingKm = realKm !== null ? Math.max(0, expectedKm - realKm) : null;
  const usedPct = realKm !== null ? clamp(Math.round((realKm / expectedKm) * 100)) : null;

  // ---- category scores ----
  const sys = (s: string) => result.systemScores.find((x) => x.system === s)?.score ?? 100;
  const checkScore = (ids: string[]) => {
    const vals = ids.map((i) => ck[i]).filter((v) => v && v !== "unknown");
    if (!vals.length) return null;
    return Math.round(vals.reduce((a, v) => a + (v === "good" ? 100 : v === "fair" ? 60 : 20), 0) / vals.length);
  };
  const engineScore = Math.round(Math.min(sys("fuel"), sys("ignition"), sys("air"), sys("timing"), sys("cooling")) * 0.6 + (usedPct !== null ? 100 - usedPct : 70) * 0.4);
  const sec = (id: string) => checkScore(CHECK_SECTIONS.find((x) => x.id === id)!.items.map((i) => i.id));
  const mix = (obd: number, chk: number | null) => (chk === null ? obd : Math.round((obd + chk) / 2));
  const consScore = (v: ConsumptionVerdict) => (v.level === "bad" ? 30 : v.level === "warn" ? 65 : v.level === "ok" ? 100 : null);
  const coolScore = cool && cool.verdict.level !== "unknown" ? (cool.verdict.level === "bad" ? 30 : cool.verdict.level === "warn" ? 65 : 100) : null;
  const engineChecks = [sec("engine"), sec("cooling"), consScore(oil), consScore(coolant), coolScore].filter((x): x is number => x !== null);
  const engineChk = engineChecks.length ? Math.round(engineChecks.reduce((a2, b2) => a2 + b2, 0) / engineChecks.length) : null;
  const scores: PurchaseResult["scores"] = [
    { id: "engine", ar: "المحرك والتبريد", fr: "Moteur et refroidissement", score: clamp(mix(Math.round(engineScore * (factors.length ? Math.min(...factors.map((x) => x.k)) * 0.5 + 0.5 : 1)), engineChk)) },
    { id: "gearbox", ar: "ناقل الحركة والكلتش", fr: "Boîte et embrayage", score: mix(sys("transmission"), sec("transmission")) },
    { id: "suspension", ar: "السيسبونسيو والتوجيه", fr: "Suspension et direction", score: mix(sys("chassis"), sec("suspension")) },
    { id: "brakes", ar: "الفرامل والإطارات", fr: "Freins et pneus", score: sec("brakes") ?? sys("chassis") },
    { id: "electric", ar: "الكهرباء والعقول", fr: "Électricité et calculateurs", score: mix(Math.min(sys("electrical"), sys("network"), sys("sensors")), sec("electrical")) },
    { id: "emissions", ar: "العادم والانبعاثات والوقود", fr: "Échappement, dépollution, carburant", score: clamp(mix(Math.min(sys("emissions"), sys("fuel")), sec("exhaust")) - (fuel.level === "bad" ? 20 : fuel.level === "warn" ? 10 : 0)) },
    { id: "body", ar: "الهيكل والداخل", fr: "Carrosserie et intérieur", score: sec("body") ?? 85 },
    { id: "road", ar: "تجربة الطريق", fr: "Essai routier", score: sec("road") ?? 85 },
  ];

  // ---- repairs needed ----
  const repairs = result.causes
    .filter((c) => c.probability >= 0.35)
    .slice(0, 5)
    .map((c) => ({ ar: c.name, fr: CAUSE_FR[c.id] ?? "", cost: c.cost }));
  for (const c of CHECKLIST) if (c.wear && ck[c.id] === "bad" && WEAR_COST[c.id]) repairs.push({ ar: c.ar, fr: c.fr, cost: WEAR_COST[c.id] });
  if (road?.sections.some((x) => x.id === "clutch" && x.level === "bad") && ck.clutch !== "bad") repairs.push({ ar: "الكلتش (طقم كامل)", fr: "Embrayage (kit complet)", cost: [250, 600] });
  const repairTotal: [number, number] = [repairs.reduce((a, r) => a + r.cost[0], 0), repairs.reduce((a, r) => a + r.cost[1], 0)];

  // ---- positives / negatives from the scan ----
  if (!result.dtcs.length) positives.push({ ar: "لا توجد أكواد أعطال في أي عقل", fr: "Aucun code défaut dans les calculateurs" });
  for (const d of result.dtcs.filter((x) => x.severity === "critical" || x.severity === "high").slice(0, 4)) negatives.push({ ar: `${d.code}: ${d.desc}`, fr: d.code });
  for (const x of factory ?? []) {
    if (x.status === "bad") negatives.push({ ar: x.title, fr: /هيكل/.test(x.title) ? "Calculateur d'une autre voiture" : /EGR/.test(x.title) ? "EGR désactivée" : /DPF/.test(x.title) ? "FAP supprimé" : "Non conforme usine" });
  }
  if (factory?.length && !factory.some((x) => x.status === "bad")) positives.push({ ar: "العقول أصلية ومطابقة لرقم الهيكل", fr: "Calculateurs d'origine, VIN conforme" });
  if (result.verdict.level === "safe" && result.healthScore >= 85) positives.push({ ar: `صحة ميكانيكية جيدة (${result.healthScore}/100)`, fr: `Bon état mécanique (${result.healthScore}/100)` });
  for (const c of CHECKLIST) {
    if (ck[c.id] === "bad") negatives.push({ ar: c.ar, fr: c.fr });
    else if (ck[c.id] === "good" && ["body", "rust", "noise", "gearbox", "clutch", "steering", "coolant_state"].includes(c.id)) positives.push({ ar: c.ar + ": جيد", fr: c.fr + " : bon" });
  }
  if (cool && cool.verdict.level !== "unknown") {
    const bad = cool.items.filter((x) => x.level === "bad" || x.level === "warn");
    if (bad.length) for (const x of bad) negatives.push({ ar: `اختبار التبريد: ${x.ar} ${x.level === "bad" ? "فيه عطل" : "يحتاج فحص"}`, fr: `Test refroidissement : ${x.fr} ${x.level === "bad" ? "en défaut" : "à contrôler"}` });
    else positives.push({ ar: "اختبار التبريد: الثرموستات والمروحة والرادياتير سليمة", fr: "Test refroidissement : calorstat, ventilateur et radiateur corrects" });
  }
  if (road && road.verdict.level !== "unknown") {
    if (roadIssues.length) for (const x of roadIssues) negatives.push({ ar: `تجربة الطريق: ${x.ar} ${x.level === "bad" ? "فيه عطل" : "يحتاج فحص"}`, fr: `Essai routier : ${x.fr} ${x.level === "bad" ? "en défaut" : "à contrôler"}` });
    else positives.push({ ar: `تجربة الطريق سليمة (${road.km} كم)`, fr: `Essai routier correct (${road.km} km)` });
  }
  for (const v of [oil, coolant, fuel]) {
    if (v.level === "bad" || v.level === "warn") negatives.push({ ar: v.ar, fr: v.fr });
    else if (v.level === "ok") positives.push({ ar: v.ar, fr: v.fr });
  }
  if (remainingKm !== null && usedPct !== null && usedPct < 50) positives.push({ ar: `المحرك في النصف الأول من عمره تقديريًا (${usedPct}%)`, fr: `Moteur dans la première moitié de sa vie (≈${usedPct} %)` });
  if (usedPct !== null && usedPct >= 80) negatives.push({ ar: `المحرك استهلك حوالي ${usedPct}% من عمره التقديري`, fr: `Moteur ≈${usedPct} % de sa durée de vie estimée` });

  // ---- body / paint ----
  const body = summarizeBody(input.body ?? {});
  const bodyMarked = body.lines.length > 0;
  if (bodyMarked) {
    const b = scores.find((x) => x.id === "body")!;
    b.score = clamp(Math.min(b.score, 100 - body.penalty * 3));
    if (body.accident) negatives.push({ ar: "علامات حادث قوي في الهيكل (قطع هيكلية معجونة أو مبدّلة)", fr: "Signes d'accident important (structure mastiquée / remplacée)" });
    const c = body.counts;
    const parts = [c.repainted && `${c.repainted} مبنترة`, c.putty && `${c.putty} معجون`, c.replaced && `${c.replaced} مبدّلة`, c.dent && `${c.dent} مضروبة`, c.scratch && `${c.scratch} مخدوشة`].filter(Boolean);
    const partsFr = [c.repainted && `${c.repainted} repeinte(s)`, c.putty && `${c.putty} mastic`, c.replaced && `${c.replaced} remplacée(s)`, c.dent && `${c.dent} bosse(s)`, c.scratch && `${c.scratch} rayure(s)`].filter(Boolean);
    negatives.push({ ar: `الهيكل: ${parts.join("، ")}`, fr: `Carrosserie : ${partsFr.join(", ")}` });
  } else if (input.body && Object.keys(input.body).length) {
    positives.push({ ar: "الهيكل أصلي بدون بنتورة", fr: "Carrosserie d'origine" });
  }

  // ---- papers vs car ----
  const ecuVin = full?.vin ?? scan.vehicle.vin ?? null;
  const cg = (input.cgVin ?? "").replace(/\s/g, "").toUpperCase();
  const papersMismatch = !!(cg.length >= 11 && ecuVin && ecuVin.toUpperCase() !== cg);
  if (papersMismatch) negatives.unshift({ ar: `رقم الهيكل في البطاقة الرمادية (${cg}) لا يطابق رقم الهيكل في كمبيوتر السيارة (${ecuVin})`, fr: "VIN carte grise ≠ VIN calculateur" });
  else if (cg.length === 17 && ecuVin) positives.push({ ar: "رقم الهيكل في البطاقة الرمادية مطابق لكمبيوتر السيارة", fr: "VIN carte grise conforme au calculateur" });

  // ---- recommendation ----
  let rec = 100 - (100 - result.healthScore) * 0.5;
  rec -= { rolled_back: 35, suspicious: 15, insufficient: 3, consistent: 0 }[mileage?.status ?? "insufficient"];
  for (const x of factory ?? []) if (x.status === "bad") rec -= /هيكل/.test(x.title) ? 15 : 10;
  if (usedPct !== null) rec -= usedPct >= 85 ? 18 : usedPct >= 70 ? 8 : usedPct >= 55 ? 3 : 0;
  rec -= { stop: 25, caution: 6, safe: 0 }[result.verdict.level];
  for (const c of CHECKLIST) {
    const w = c.weight ?? 5;
    if (ck[c.id] === "bad") rec -= c.wear ? w * 0.6 : w;
    else if (ck[c.id] === "fair" && !c.wear) rec -= w / 4;
  }
  rec -= consPenalty;
  if (ageYears !== null && ageYears > 15) rec -= 5;
  rec -= body.penalty;
  if (papersMismatch) rec -= 25;
  const recommendation = clamp(Math.round(rec));
  const verdict: PurchaseResult["verdict"] =
    recommendation >= 75
      ? { level: "buy", ar: "أنصح بالشراء", fr: "Achat conseillé" }
      : recommendation >= 50
        ? { level: "negotiate", ar: "اشترِ بعد التفاوض أو الإصلاح", fr: "Acheter après négociation / réparation" }
        : { level: "avoid", ar: "لا أنصح بالشراء", fr: "Achat déconseillé" };

  return { recommendation, verdict, realKm, displayedKm, mileageTrust, year, ageYears, kmPerYear, engineLife: { baseKm, expectedKm, remainingKm, usedPct, factors }, scores, positives, negatives, repairs, repairTotal, consumption: { oil, coolant, fuel } };
}

function fmt(n: number | null | undefined) {
  return n == null ? "—" : n.toLocaleString("fr-FR") + " km";
}

function fmtAr(n: number | null | undefined) {
  return n == null ? "—" : n.toLocaleString("fr-FR") + " كم";
}
