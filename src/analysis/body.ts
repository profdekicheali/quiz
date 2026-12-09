/**
 * Body / paint condition: panels, a parser for the mechanic's free text (Arabic, Algerian darija, French),
 * and the effect on the buy recommendation.
 */

export type PanelState = "original" | "repainted" | "putty" | "replaced" | "dent" | "scratch";

export const PANELS: { id: string; ar: string; fr: string; structural?: boolean }[] = [
  { id: "bumper_f", ar: "الصدام الأمامي", fr: "Pare-chocs avant" },
  { id: "hood", ar: "الكبوت", fr: "Capot" },
  { id: "fender_fl", ar: "الرفراف الأمامي الأيسر", fr: "Aile avant gauche" },
  { id: "fender_fr", ar: "الرفراف الأمامي الأيمن", fr: "Aile avant droite" },
  { id: "door_fl", ar: "الباب الأمامي الأيسر", fr: "Porte avant gauche" },
  { id: "door_fr", ar: "الباب الأمامي الأيمن", fr: "Porte avant droite" },
  { id: "door_rl", ar: "الباب الخلفي الأيسر", fr: "Porte arrière gauche" },
  { id: "door_rr", ar: "الباب الخلفي الأيمن", fr: "Porte arrière droite" },
  { id: "sill_l", ar: "العتبة اليسرى (bas de caisse)", fr: "Bas de caisse gauche", structural: true },
  { id: "sill_r", ar: "العتبة اليمنى (bas de caisse)", fr: "Bas de caisse droit", structural: true },
  { id: "roof", ar: "السقف", fr: "Pavillon (toit)", structural: true },
  { id: "quarter_rl", ar: "الرفراف الخلفي الأيسر", fr: "Aile arrière gauche (custode)", structural: true },
  { id: "quarter_rr", ar: "الرفراف الخلفي الأيمن", fr: "Aile arrière droite (custode)", structural: true },
  { id: "trunk", ar: "الصندوق (الكوفر)", fr: "Coffre / hayon" },
  { id: "bumper_r", ar: "الصدام الخلفي", fr: "Pare-chocs arrière" },
];

export const STATES: { id: PanelState; ar: string; fr: string; color: string; penalty: number }[] = [
  { id: "original", ar: "أصلي", fr: "Origine", color: "", penalty: 0 },
  { id: "repainted", ar: "مبنتر (طلاء جديد)", fr: "Repeint", color: "#ff8a00", penalty: 1 },
  { id: "putty", ar: "معجون (mastic)", fr: "Mastic", color: "#e53935", penalty: 4 },
  { id: "replaced", ar: "مبدّل", fr: "Remplacé", color: "#1e88e5", penalty: 5 },
  { id: "dent", ar: "مضروب (bosse)", fr: "Bosse", color: "#8e24aa", penalty: 2 },
  { id: "scratch", ar: "مخدوش", fr: "Rayure", color: "#f2c200", penalty: 1 },
];

export type BodyMap = Record<string, PanelState>;

// ---------- free-text parser ----------
const STATE_WORDS: [PanelState, RegExp][] = [
  ["putty", /معجون|معجن|مستيك|ماستيك|mastic|enduit/i],
  ["replaced", /مبد[ّ]?ل|تبد[ّ]?ل|بدلو|مبدول|جديد|chang[ée]|remplac[ée]|neuf|neuve/i],
  ["repainted", /مبنتر|بنتور|بانتور|مصبوغ|صبغ|مدهون|دهن|طلاء|repeint|peinture|peint/i],
  ["dent", /مضروب|ضرب|مطبوع|خبط|مزلق|bosse|enfonc|cabossé/i],
  ["scratch", /مخدوش|خدش|مشخوط|شخط|ray[ée]|rayure|griff/i],
  ["original", /أصلي|اصلي|ورجين|origine|d'origine|propre|نظيف/i],
];

const LEFT = /أيسر|ايسر|يسار|اليسرى|يسرى|شمال|الشمال|gauche|\bG\b|conducteur|السائق|الشيفور/i;
const RIGHT = /أيمن|ايمن|يمين|اليمنى|يمنى|droit|droite|\bD\b|passager|الراكب/i;
const FRONT = /أمامي|امامي|الأمامي|قدام|القدام|القدامي|avant|\bAV\b/i;
const REAR = /خلفي|الخلفي|لور|اللور|تالي|التالي|arri[eè]re|\bAR\b/i;

function sideOf(t: string): ("l" | "r")[] {
  const l = LEFT.test(t);
  const r = RIGHT.test(t);
  if (l && !r) return ["l"];
  if (r && !l) return ["r"];
  return ["l", "r"];
}
function endOf(t: string): ("f" | "r")[] {
  const f = FRONT.test(t);
  const r = REAR.test(t);
  if (f && !r) return ["f"];
  if (r && !f) return ["r"];
  return ["f", "r"];
}

/** Panels mentioned in one clause. */
function panelsIn(t: string): string[] {
  if (/كامل|كلها|الكل|toute la voiture|totalit|entier|tout le v/i.test(t)) return PANELS.map((p) => p.id);
  const out: string[] = [];
  const sides = sideOf(t);
  const ends = endOf(t);
  const clean = t.replace(/الباب الخلفي للصندوق|باب الصندوق/g, "الصندوق");
  if (/صدام|باراشوك|بارشوك|parechoc|pare-choc|pare choc|بارشوك|parachoc/i.test(clean)) ends.forEach((e) => out.push(e === "f" ? "bumper_f" : "bumper_r"));
  if (/كبوت|كابو|capot|غطاء المحرك/i.test(clean)) out.push("hood");
  if (/صندوق|كوفر|كوفغ|coffre|malle|hayon/i.test(clean)) out.push("trunk");
  if (/سقف|pavillon|toit/i.test(clean)) out.push("roof");
  if (/عتب|بادج|bas de caisse|bas-de-caisse/i.test(clean)) sides.forEach((s) => out.push("sill_" + s));
  if (/باب|بيبان|أبواب|ابواب|porte/i.test(clean) && !/صندوق|coffre/i.test(clean)) {
    for (const e of ends) for (const s of sides) out.push(`door_${e === "f" ? "f" : "r"}${s}`);
  }
  if (/رفراف|رفرف|جناح|aile|garde.?boue|custode/i.test(clean)) {
    const custode = /custode/i.test(clean);
    for (const e of custode ? ["r" as const] : ends) for (const s of sides) out.push(e === "f" ? `fender_f${s}` : `quarter_r${s}`);
  }
  return out;
}

function stateIn(t: string): PanelState | null {
  for (const [s, re] of STATE_WORDS) if (re.test(t)) return s;
  return null;
}

/** Parse the mechanic's description into a panel map. Unmentioned panels stay as they are. */
export function parseBodyText(text: string, base: BodyMap = {}): { map: BodyMap; unknown: string[] } {
  const map: BodyMap = { ...base };
  const unknown: string[] = [];
  const clauses = text
    .split(/[\n،,;.؛]+|\s+و(?=\s*(?:ال|باب|رفراف|سقف|كبوت|صدام|صندوق))|\s+et\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
  let last: string[] = [];
  let lastState: PanelState | null = null;
  for (const c of clauses) {
    let panels = panelsIn(c);
    const st = stateIn(c);
    if (!panels.length && st && last.length) panels = last; // "...، ومعجون" → previous panels
    if (panels.length && !st && lastState) {
      panels.forEach((p) => (map[p] = lastState!)); // "الباب الأيسر مبنتر، والكبوت" → same state
      last = panels;
      continue;
    }
    if (!panels.length || !st) {
      unknown.push(c);
      continue;
    }
    panels.forEach((p) => (map[p] = st));
    last = panels;
    lastState = st;
  }
  return { map, unknown };
}

export interface BodySummary {
  counts: Record<PanelState, number>;
  penalty: number;
  accident: boolean;
  lines: { ar: string; fr: string }[];
}

export function summarizeBody(map: BodyMap): BodySummary {
  const counts = { original: 0, repainted: 0, putty: 0, replaced: 0, dent: 0, scratch: 0 } as Record<PanelState, number>;
  let penalty = 0;
  const lines: BodySummary["lines"] = [];
  for (const p of PANELS) {
    const s = map[p.id] ?? "original";
    counts[s]++;
    const st = STATES.find((x) => x.id === s)!;
    penalty += st.penalty * (p.structural && (s === "putty" || s === "replaced") ? 2 : 1);
    if (s !== "original") lines.push({ ar: `${p.ar}: ${st.ar}`, fr: `${p.fr} : ${st.fr}` });
  }
  const structuralHit = PANELS.filter((p) => p.structural && ["putty", "replaced"].includes(map[p.id] ?? "")).length;
  const accident = structuralHit >= 1 || counts.replaced + counts.putty >= 4;
  if (accident) penalty += 10;
  return { counts, penalty, accident, lines };
}
