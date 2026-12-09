/**
 * ELM327 simulator: answers AT and OBD commands like a real adapter on a CAN car,
 * driven by a scenario (a car with a specific fault). Used for demos and tests.
 */
import type { Transport } from "./transport";
import { PIDS, type LiveKey } from "./pids";
import type { Phase } from "../analysis/types";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  vin: string;
  stored: string[];
  pending: string[];
  permanent: string[];
  freeze?: { dtc: string; values: Partial<Record<LiveKey, number>> };
  batteryOff: number;
  fuel?: "gasoline" | "diesel";
  displacementL?: number;
  /** modules reachable over UDS; defaults to engine + gearbox */
  ecus?: SimEcu[];
  /** cooling-system behaviour used by the cold-start cooling test */
  cooling?: { stuckOpen?: boolean; fanWorks?: boolean; radiatorEff?: number; openC?: number };
  /** road-test behaviour: slipping clutch (max extra engine speed under hard acceleration, 0.2 = +20%) */
  road?: { clutchSlip?: number };
  live: (phase: Phase, t: number, rnd: () => number) => Partial<Record<LiveKey, number>>;
}

export interface SimEcu {
  short: string;
  req: number;
  res: number;
  vin?: string;
  partNumber?: string;
  swVersion?: string;
  systemName?: string;
  /** raw DIDs (e.g. odometer locations) */
  dids?: Record<number, number[]>;
  dtcs?: { code: string; ftb?: number; status?: number; snapshot?: { rpm?: number; coolant?: number; speed?: number; km?: number } }[];
  /** actuator tests supported by this ECU (IO control DIDs) */
  actuators?: number[];
}

const u24 = (n: number) => [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

/** diesel engine model: desired vs actual for rail, boost, EGR, DPF */
function diesel(
  phase: Phase,
  t: number,
  rnd: () => number,
  o: { railDefIdle?: number; railDefHigh?: number; boostDef?: number; egrOff?: boolean; egrStuck?: boolean; dpfIdle?: number; dpfHigh?: number; dpfFlat?: boolean; coolant?: number; volts?: number } = {},
): Partial<Record<LiveKey, number>> {
  const drive = phase === "drive";
  const high = phase === "high" || phase === "o2" || drive;
  const rpm = (drive ? 2100 : high ? 2500 : 820) + noise(rnd, 10);
  const railCmd = high ? 820 : 290;
  const railAct = railCmd * (1 - (high ? o.railDefHigh ?? 0 : o.railDefIdle ?? 0)) + noise(rnd, 6);
  const boostCmd = high ? 175 : 102;
  const boostAct = high ? boostCmd * (1 - (o.boostDef ?? 0)) + noise(rnd, 2) : 101 + noise(rnd, 1);
  const egrCmd = o.egrOff ? 0 : high ? 12 : 38;
  const egrError = o.egrStuck ? (high ? 30 : -35) : noise(rnd, 3);
  const dpf = o.dpfFlat ? 0 : (high ? o.dpfHigh ?? 3.2 : o.dpfIdle ?? 0.6) + noise(rnd, 0.1);
  return {
    rpm,
    speed: drive ? 85 + noise(rnd, 3) : 0,
    load: drive ? 45 : high ? 32 : 18,
    throttle: high ? 22 : 0,
    coolant: o.coolant ?? 88,
    iat: 32,
    map: boostAct,
    maf: high ? 48 + noise(rnd, 1) : 14 + noise(rnd, 0.5),
    railPressure: railAct,
    railCmd,
    railAct,
    boostCmd,
    boostAct,
    egrCmd,
    egrError,
    dpfDelta: dpf,
    fuelRate: drive ? 4.6 + noise(rnd, 0.3) : high ? 2.6 + noise(rnd, 0.1) : 0.72 + noise(rnd, 0.03),
    moduleVoltage: (o.volts ?? 14.2) + noise(rnd, 0.05),
    runtime: 1500 + t / 1000,
    fuelLevel: 40,
    baro: 100,
    ambient: 27,
  };
}

const noise = (rnd: () => number, amp: number) => (rnd() - 0.5) * 2 * amp;
/** narrowband O2 sensor: square-ish wave around stoich */
const o2wave = (t: number, hz: number, lo = 0.1, hi = 0.85) => (Math.sin(t * 2 * Math.PI * hz) > 0 ? hi : lo);

function base(phase: Phase, t: number, rnd: () => number, o: { trimIdle?: number; trimHigh?: number; mafScale?: number; rpmJitter?: number; coolant?: number; volts?: number; catRatio?: number; upHz?: number } = {}) {
  const drive = phase === "drive";
  const high = phase === "high" || phase === "o2" || drive;
  const rpm = (drive ? 2300 : high ? 2500 : 750) + noise(rnd, o.rpmJitter ?? 12);
  const trim = high ? o.trimHigh ?? 0 : o.trimIdle ?? 0;
  const ltft = trim * 0.75;
  const stft = trim * 0.25 + noise(rnd, 2.5);
  const map = drive ? 55 : high ? 36 : 31;
  const iat = 30;
  // true airflow from speed density with VE 0.8
  const rho = (map * 1000) / (287.05 * (iat + 273.15));
  const trueMaf = rho * (2.0 / 1000) * (rpm / 120) * 1000 * (high ? 0.82 : 0.75);
  const up = o2wave(t / 1000, o.upHz ?? 1.2) + noise(rnd, 0.04);
  const cr = o.catRatio ?? 0.08;
  const down = 0.65 + (up - 0.47) * cr + noise(rnd, 0.015);
  return {
    rpm,
    speed: drive ? 85 + noise(rnd, 3) : 0,
    load: drive ? 45 : high ? 28 : 22 + noise(rnd, 1),
    throttle: high ? 14 : 3,
    coolant: o.coolant ?? 90,
    iat,
    map,
    maf: Math.round(trueMaf * (o.mafScale ?? 1) * 100) / 100,
    stft1: stft,
    ltft1: ltft,
    stft2: trim * 0.25 + noise(rnd, 2.5),
    ltft2: ltft,
    timing: high ? 30 : 12 + noise(rnd, 1),
    o2b1s1: Math.max(0, up),
    o2b1s2: Math.max(0, down),
    moduleVoltage: (o.volts ?? 14.1) + noise(rnd, 0.05),
    runtime: 1200 + t / 1000,
    fuelLevel: 55,
    baro: 100,
    ambient: 28,
  } as Partial<Record<LiveKey, number>>;
}

export const SCENARIOS: Scenario[] = [
  {
    id: "vacuum_leak",
    name: "تويوتا كامري 2.0 - تسريب فاكيوم",
    description: "P0171 + P0174 مع رجفة خمول. التصحيح يتحسن عند 2500 دورة.",
    vin: "JTNB11HK0J3000001",
    stored: ["P0171", "P0174"],
    pending: ["P0300"],
    permanent: [],
    freeze: { dtc: "P0171", values: { rpm: 760, load: 20, coolant: 89, speed: 0, stft1: 9, ltft1: 17 } },
    batteryOff: 12.6,
    live: (p, t, r) => base(p, t, r, { trimIdle: 22, trimHigh: 6, mafScale: 0.82, rpmJitter: 70 }),
  },
  {
    id: "dirty_maf",
    name: "هيونداي إلنترا 2.0 - حساس MAF متسخ",
    description: "P0171 + P0101. الخليط فقير في كل الدورات وقراءة MAF منخفضة.",
    vin: "KMHD84LF5JU000002",
    stored: ["P0171", "P0101"],
    pending: [],
    permanent: [],
    freeze: { dtc: "P0171", values: { rpm: 2400, load: 45, coolant: 90, speed: 70 } },
    batteryOff: 12.55,
    live: (p, t, r) => base(p, t, r, { trimIdle: 14, trimHigh: 17, mafScale: 0.62 }),
  },
  {
    id: "coil_cyl3",
    name: "نيسان صني 1.6 - كويل الأسطوانة 3",
    description: "P0303 مع لقطة تجميد تحت حمل عالٍ ولمبة تومض.",
    vin: "3N1CN7AP0JL000003",
    stored: ["P0303"],
    pending: ["P0420"],
    permanent: [],
    freeze: { dtc: "P0303", values: { rpm: 3100, load: 78, coolant: 92, speed: 95 } },
    batteryOff: 12.6,
    live: (p, t, r) => base(p, t, r, { trimIdle: 3, trimHigh: 2, rpmJitter: 60 }),
  },
  {
    id: "bad_cat",
    name: "هوندا سيفيك 1.8 - محفز منتهي",
    description: "P0420 والحساس الخلفي يتذبذب مثل الأمامي.",
    vin: "19XFC2F59JE000004",
    stored: ["P0420"],
    pending: [],
    permanent: ["P0420"],
    batteryOff: 12.65,
    live: (p, t, r) => base(p, t, r, { trimIdle: 2, trimHigh: 1, catRatio: 0.9 }),
  },
  {
    id: "thermostat",
    name: "كيا سبورتاج 2.4 - ثرموستات مفتوح",
    description: "P0128 والحرارة لا تتجاوز 68°C بعد 20 دقيقة.",
    vin: "KNDPM3AC5J7000005",
    stored: ["P0128"],
    pending: [],
    permanent: [],
    batteryOff: 12.5,
    cooling: { stuckOpen: true },
    live: (p, t, r) => base(p, t, r, { trimIdle: 4, trimHigh: 3, coolant: 68 }),
  },
  {
    id: "charging",
    name: "شيفروليه كروز 1.8 - دينمو ضعيف",
    description: "U0140 + U0155 + P0562 مع جهد تشغيل 12.4V.",
    vin: "1G1PC5SB5E7000006",
    stored: ["P0562", "U0140", "U0155"],
    pending: [],
    permanent: [],
    batteryOff: 12.1,
    live: (p, t, r) => base(p, t, r, { volts: 12.4 }),
  },
  {
    id: "healthy",
    name: "سيارة سليمة",
    description: "لا أكواد، وجميع القيم طبيعية.",
    vin: "WVWZZZAUZJW000007",
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.65,
    live: (p, t, r) => base(p, t, r, {}),
  },
  {
    id: "golf_odo",
    name: "فولكسفاغن غولف 7 2.0 TDI - عداد مُرجَع",
    description: "لوحة العدادات تقول 98,450 كم، لكن المحرك والقير والـ ABS سجلت حوالي 246,900 كم.",
    vin: "WVWZZZAUZHW123456",
    fuel: "diesel",
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.6,
    ecus: [
      { short: "ECM", req: 0x7e0, res: 0x7e8, partNumber: "04L906021DT", swVersion: "5427", systemName: "R4 2.0L TDI", dids: { 0x295a: u24(246910) } },
      { short: "TCM", req: 0x7e1, res: 0x7e9, partNumber: "0D9300012L", swVersion: "4108", systemName: "DSG DQ250", dids: { 0x295a: u24(246880) } },
      { short: "GW", req: 0x710, res: 0x77a, partNumber: "5Q0907530M", swVersion: "1410", systemName: "GW MQB" },
      { short: "ABS", req: 0x713, res: 0x77d, partNumber: "5Q0907379Q", swVersion: "0640", systemName: "ESP MK100", dids: { 0x295a: u24(246700) }, dtcs: [{ code: "C0045", ftb: 0x29, status: 0x08, snapshot: { speed: 74, km: 231560 } }] },
      { short: "IC", req: 0x714, res: 0x77e, partNumber: "5G1920741C", swVersion: "0611", systemName: "KOMBI", dids: { 0x2203: u24(98450) } },
      { short: "SRS", req: 0x715, res: 0x77f, partNumber: "5Q0959655J", swVersion: "0752", systemName: "AIRBAG VW20" },
    ],
    live: (p, t, r) => diesel(p, t, r, {}),
  },
  {
    id: "clio_abs_swap",
    name: "رونو كليو 4 1.5 dCi - عقل ABS من سيارة أخرى",
    description: "رقم الهيكل داخل عقل ABS لا يطابق السيارة، مع كود حساس سرعة عجلة. العداد مخزن في عنوان غير معروف (للتجربة مع معالج اكتشاف الكيلومتراج).",
    vin: "VF15RBJ0D52345678",
    fuel: "diesel",
    displacementL: 1.5,
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.55,
    ecus: [
      { short: "ECM", req: 0x7e0, res: 0x7e8, partNumber: "237104142R", swVersion: "1F3C", systemName: "SID310 K9K" },
      { short: "ABS", req: 0x740, res: 0x760, vin: "VF15RBJ0D49911223", partNumber: "476605335R", swVersion: "0820", systemName: "ABS 9", dtcs: [{ code: "C0040", ftb: 0x31, status: 0x09, snapshot: { speed: 62, km: 134180 } }] },
      { short: "IC", req: 0x743, res: 0x763, partNumber: "248105162R", swVersion: "0301", systemName: "TDB", dids: { 0x2202: u24(134215) } },
      { short: "UCH", req: 0x745, res: 0x765, partNumber: "284B13505R", swVersion: "0712", systemName: "UCH", dids: { 0x0207: u24(134220) } },
      { short: "SRS", req: 0x752, res: 0x772, partNumber: "985105570R", swVersion: "0410", systemName: "AIRBAG" },
    ],
    live: (p, t, r) => diesel(p, t, r, {}),
  },
  {
    id: "hdi_rail",
    name: "بيجو 308 1.6 HDi - ضغط الريل منخفض",
    description: "P0087: الضغط الفعلي أقل من المطلوب بـ 22% عند 2500 دورة وطبيعي تقريبًا في الخمول.",
    vin: "VF3LBBHZ6ES123456",
    fuel: "diesel",
    displacementL: 1.6,
    stored: ["P0087"],
    pending: [],
    permanent: [],
    freeze: { dtc: "P0087", values: { rpm: 2900, load: 72, coolant: 87, speed: 88 } },
    batteryOff: 12.6,
    ecus: [
      { short: "ECM", req: 0x7e0, res: 0x7e8, partNumber: "9677736680", swVersion: "0521", systemName: "SID807 DV6", dtcs: [{ code: "P0087", ftb: 0x00, status: 0x0b, snapshot: { rpm: 2900, coolant: 87, speed: 88, km: 187450 } }], actuators: [0x0301] },
      { short: "BSI", req: 0x752, res: 0x652, partNumber: "9675648780", swVersion: "0311", systemName: "BSI" },
    ],
    live: (p, t, r) => diesel(p, t, r, { railDefIdle: 0.03, railDefHigh: 0.22 }),
  },
  {
    id: "crdi_boost",
    name: "كيا سبورتاج 2.0 CRDi - ضعف ضغط التيربو",
    description: "P0299: الضغط الفعلي أقل من المطلوب بـ 25% تحت الحمل، والريل وEGR طبيعيان.",
    vin: "KNAPH81BDJ7123456",
    fuel: "diesel",
    stored: ["P0299"],
    pending: [],
    permanent: [],
    freeze: { dtc: "P0299", values: { rpm: 2600, load: 85, coolant: 90, speed: 95 } },
    batteryOff: 12.6,
    ecus: [
      { short: "ECM", req: 0x7e0, res: 0x7e8, partNumber: "391012F370", swVersion: "D4HA", systemName: "EDC17 R-Engine", dtcs: [{ code: "P0299", ftb: 0x00, status: 0x0b }] },
      { short: "ABS", req: 0x7d1, res: 0x7d9, partNumber: "58920D7210", swVersion: "0110", systemName: "ESC" },
    ],
    live: (p, t, r) => diesel(p, t, r, { boostDef: 0.25 }),
  },
  {
    id: "leon_delete",
    name: "سيات ليون 2.0 TDI - EGR و DPF ملغيان ببرمجة",
    description: "لا أكواد، لكن EGR مطلوب 0% دائمًا وفرق ضغط DPF صفر ثابت: علامات تعديل برمجي.",
    vin: "VSSZZZ5FZJR123456",
    fuel: "diesel",
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.6,
    ecus: [{ short: "ECM", req: 0x7e0, res: 0x7e8, partNumber: "04L906021DT", swVersion: "9971", systemName: "R4 2.0L TDI" }],
    live: (p, t, r) => diesel(p, t, r, { egrOff: true, dpfFlat: true }),
  },
  {
    id: "fan_dead",
    name: "رونو سامبول 1.6 - مروحة الرادياتير لا تشتغل",
    description: "لا أكواد. في الخمول تصعد الحرارة فوق 105°C لأن المروحة لا تشتغل، وفي الطريق عادية. للتجربة مع «اختبار التبريد».",
    vin: "VF1LBN0C512345678",
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.6,
    displacementL: 1.6,
    cooling: { fanWorks: false },
    live: (p, t, r) => base(p, t, r, {}),
  },
  {
    id: "clutch_slip",
    name: "داسيا لوغان 1.5 dCi - الكلتش ينزلق",
    description: "لا أكواد. في تجربة الطريق ترتفع الدورات والسرعة لا تتبعها عند التسارع القوي. للتجربة مع «تجربة الطريق الشاملة».",
    vin: "UU14SDAG545123456",
    fuel: "diesel",
    displacementL: 1.5,
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.6,
    road: { clutchSlip: 0.22 },
    live: (p, t, r) => diesel(p, t, r, {}),
  },
  {
    id: "radiator_clogged",
    name: "هيونداي أكسنت 1.4 - رادياتير مسدود",
    description: "المروحة تشتغل لكن الحرارة تنزل ببطء، وترتفع في الطريق. للتجربة مع «اختبار التبريد».",
    vin: "KMHCT41BAEU123456",
    stored: [],
    pending: [],
    permanent: [],
    batteryOff: 12.6,
    displacementL: 1.4,
    cooling: { radiatorEff: 0.45 },
    live: (p, t, r) => base(p, t, r, {}),
  },
];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).toUpperCase().padStart(2, "0");

function encodeDtc(code: string): string {
  const letter = "PCBU".indexOf(code[0]);
  const a = (letter << 6) | (parseInt(code[1], 16) << 4) | parseInt(code[2], 16);
  return hex(a) + code.slice(3);
}

function encodePid(key: LiveKey, v: number): string {
  switch (key) {
    case "rpm": {
      const n = Math.round(v * 4);
      return hex(n >> 8) + hex(n & 0xff);
    }
    case "maf": {
      const n = Math.round(v * 100);
      return hex(n >> 8) + hex(n & 0xff);
    }
    case "moduleVoltage": {
      const n = Math.round(v * 1000);
      return hex(n >> 8) + hex(n & 0xff);
    }
    case "runtime": {
      const n = Math.round(v);
      return hex(n >> 8) + hex(n & 0xff);
    }
    case "coolant":
    case "iat":
    case "ambient":
    case "oilTemp":
      return hex(v + 40);
    case "stft1":
    case "ltft1":
    case "stft2":
    case "ltft2":
      return hex((v * 128) / 100 + 128);
    case "load":
    case "throttle":
    case "fuelLevel":
      return hex((v * 255) / 100);
    case "timing":
      return hex((v + 64) * 2);
    case "o2b1s1":
    case "o2b1s2":
    case "o2b2s1":
      return hex(v * 200) + "FF";
    case "fuelPressure":
      return hex(v / 3);
    case "railPressure":
      return u16hex(v * 10);
    case "egrCmd":
      return hex((v * 255) / 100);
    case "egrError":
      return hex((v * 128) / 100 + 128);
    case "fuelRate":
      return u16hex(v * 20);
    case "odometer": {
      const n = Math.round(v * 10);
      return hex((n >>> 24) & 0xff) + hex((n >> 16) & 0xff) + hex((n >> 8) & 0xff) + hex(n & 0xff);
    }
    default:
      return hex(v);
  }
}

const u16hex = (v: number) => {
  const n = Math.max(0, Math.min(0xffff, Math.round(v)));
  return hex(n >> 8) + hex(n & 0xff);
};

/** Mode 01 data bytes for a PID, handling PIDs that carry several values. */
function encodeObdPid(pid: number, live: Partial<Record<LiveKey, number>>): string | null {
  if (pid === 0x6d) {
    if (live.railCmd === undefined) return null;
    return "03" + u16hex(live.railCmd * 10) + u16hex((live.railAct ?? 0) * 10) + "000000000000";
  }
  if (pid === 0x70) {
    if (live.boostCmd === undefined) return null;
    return "03" + u16hex(live.boostCmd / 0.03125) + u16hex((live.boostAct ?? 0) / 0.03125) + "0000000000";
  }
  if (pid === 0x7a) {
    if (live.dpfDelta === undefined) return null;
    const n = Math.round(live.dpfDelta / 0.01) & 0xffff;
    return "01" + hex(n >> 8) + hex(n & 0xff) + "00000000";
  }
  const def = PIDS.find((p) => p.pid === pid);
  if (!def) return null;
  const v = live[def.key];
  return v === undefined ? null : encodePid(def.key, v);
}

/** Format a response the way an ELM327 prints it with headers OFF (CAN multi-frame uses "N:" lines). */
function elmFormat(full: string): string {
  if (full.length / 2 <= 7) return full;
  const bytes = full.length / 2;
  const lines = [bytes.toString(16).toUpperCase().padStart(3, "0")];
  lines.push("0:" + full.slice(0, 12));
  let rest = full.slice(12);
  let i = 1;
  while (rest.length) {
    lines.push(`${(i % 16).toString(16).toUpperCase()}:` + rest.slice(0, 14).padEnd(14, "0"));
    rest = rest.slice(14);
    i++;
  }
  return lines.join("\r");
}

/** ISO-TP frames as printed with headers ON (ATH1 ATS0), padded with AA like many ECUs do. */
function isoTpFrames(id: number, ext: boolean, data: number[]): string[] {
  const idStr = id.toString(16).toUpperCase().padStart(ext ? 8 : 3, "0");
  const pad = (b: number[]) => [...b, ...Array(8 - b.length).fill(0xaa)].map(hex).join("");
  if (data.length <= 7) return [idStr + pad([data.length, ...data])];
  const out = [idStr + pad([0x10 | (data.length >> 8), data.length & 0xff, ...data.slice(0, 6)])];
  let sn = 1;
  for (let i = 6; i < data.length; i += 7) {
    out.push(idStr + pad([0x20 | (sn & 0x0f), ...data.slice(i, i + 7)]));
    sn++;
  }
  return out;
}

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function encodeDtcBytes(code: string): [number, number] {
  const letter = "PCBU".indexOf(code[0]);
  return [(letter << 6) | (parseInt(code[1], 16) << 4) | parseInt(code[2], 16), parseInt(code.slice(3), 16)];
}

function supportedBitmap(base: number, live: Partial<Record<LiveKey, number>>): string {
  const pids = new Set<number>([0x01, 0x20, 0x40, 0x60, 0x80, 0xa0]);
  PIDS.forEach((p) => live[p.key] !== undefined && pids.add(p.pid));
  let out = "";
  for (let byte = 0; byte < 4; byte++) {
    let b = 0;
    for (let bit = 0; bit < 8; bit++) if (pids.has(base + byte * 8 + bit + 1)) b |= 0x80 >> bit;
    out += hex(b);
  }
  return out;
}

export class SimulatorTransport implements Transport {
  readonly kind = "sim" as const;
  readonly name: string;
  private listeners: ((s: string) => void)[] = [];
  private start = Date.now();
  private rnd: () => number;
  public phase: Phase = "idle";
  public engineRunning = true;
  /** cold-start thermal model (only while a cooling test runs) */
  public thermal: { T: number; last: number; fanOn: boolean; accel: number; ac: boolean } | null = null;

  /** Start the cooling test from a cold engine. Simulated time runs `accel` times faster. */
  startColdTest(accel = 20, ambient = 22) {
    this.thermal = { T: ambient, last: Date.now(), fanOn: false, accel, ac: false };
  }
  stopColdTest() {
    this.thermal = null;
  }

  /** Scripted road test (engine time runs `accel` times faster). */
  public road: { t0: number; accel: number } | null = null;
  startRoadTest(accel = 8) {
    this.road = { t0: Date.now(), accel };
  }
  stopRoadTest() {
    this.road = null;
  }
  /** engine seconds since the road test started */
  roadTime(): number {
    return this.road ? ((Date.now() - this.road.t0) / 1000) * this.road.accel : 0;
  }

  /** Driving profile: [until t (s), target speed (km/h), throttle %] — city, hard pull, cruise, overrun, stop, second pull. */
  static ROAD_PROFILE: [number, number, number][] = [
    [40, 0, 0],
    [55, 50, 40],
    [115, 50, 18],
    [130, 110, 100],
    [250, 100, 25],
    [270, 40, 0],
    [285, 0, 0],
    [330, 0, 0],
    [345, 90, 100],
    [410, 90, 22],
    [440, 0, 0],
    [470, 0, 0],
  ];

  private roadValues(live: Partial<Record<LiveKey, number>>) {
    const t = this.roadTime();
    const prof = SimulatorTransport.ROAD_PROFILE;
    const k = prof.findIndex((p) => t < p[0]);
    const [end, target, thr] = prof[k < 0 ? prof.length - 1 : k];
    const startT = k > 0 ? prof[k - 1][0] : 0;
    const startSpeed = k > 0 ? prof[k - 1][1] : 0;
    const f = Math.max(0, Math.min(1, (t - startT) / Math.max(1, end - startT)));
    const slip = this.scenario.road?.clutchSlip ?? 0;
    // a slipping clutch flares the revs while the car stops gaining speed (middle of each hard pull)
    const slipping = slip > 0 && thr >= 90 && f >= 0.25 && f <= 0.6;
    const fs = slipping ? 0.25 + (f - 0.25) * 0.1 : f > 0.6 && slip > 0 && thr >= 90 ? f - 0.315 : f;
    const speed = Math.max(0, startSpeed + (target - startSpeed) * (thr >= 90 ? Math.sqrt(Math.max(0, fs)) : f));
    const diesel = this.scenario.fuel === "diesel";
    // gear: km/h per 1000 rpm
    const gears = [8, 14, 21, 28, 36];
    const shift = diesel ? 3000 : 3600;
    let g = 0;
    while (g < gears.length - 1 && (speed / gears[g]) * 1000 > (thr >= 90 ? shift : 2200)) g++;
    let rpm = speed < 3 ? 800 : Math.max(1100, (speed / gears[g]) * 1000);
    if (slipping && g >= 2) rpm *= 1 + slip * Math.min(1, (f - 0.25) / 0.06);
    const load = speed < 3 ? 20 : thr >= 90 ? 92 : thr === 0 ? 5 : 25 + thr;
    const loadF = Math.max(0, Math.min(1, (load - 20) / 75));
    live.speed = Math.round(speed);
    live.rpm = Math.round(rpm);
    live.throttle = thr;
    live.load = load;
    if (diesel) {
      // keep the scenario's own deficit ratios (taken from its "high" phase) and scale demand with load
      const hi = this.scenario.live("high", this.now(), this.rnd);
      const railRatio = hi.railCmd ? (hi.railAct ?? hi.railCmd) / hi.railCmd : 1;
      const boostRatio = hi.boostCmd && hi.boostCmd > 101 ? ((hi.boostAct ?? hi.boostCmd) - 101) / (hi.boostCmd - 101) : 1;
      const railCmd = 290 + (1500 - 290) * loadF;
      const boostCmd = 101 + (220 - 101) * loadF;
      live.railCmd = Math.round(railCmd);
      live.railAct = Math.round(railCmd * (loadF > 0.5 ? railRatio : 1 - (1 - railRatio) / 6));
      live.railPressure = live.railAct;
      live.boostCmd = Math.round(boostCmd);
      live.boostAct = Math.round(101 + (boostCmd - 101) * boostRatio);
      live.map = live.boostAct;
      live.maf = Math.round((12 + 90 * loadF * (rpm / 3000)) * 10) / 10;
      live.fuelRate = Math.round((speed < 3 ? 0.7 : thr === 0 ? 0.05 : 0.8 + 10 * loadF * (rpm / 3000)) * 100) / 100;
      live.dpfDelta = hi.dpfDelta === 0 ? 0 : Math.round((0.6 + 14 * loadF * (rpm / 3000)) * 10) / 10;
      live.egrCmd = loadF > 0.6 ? 0 : live.egrCmd;
    } else {
      const hi = this.scenario.live("high", this.now(), this.rnd);
      live.stft1 = hi.stft1;
      live.ltft1 = hi.ltft1;
      const map = speed < 3 ? 31 : 30 + 68 * (thr / 100);
      const rho = (map * 1000) / (287.05 * 303);
      const mafScale = hi.maf && hi.map ? hi.maf / ((((hi.map * 1000) / (287.05 * 303)) * 0.002 * ((hi.rpm ?? 2500) / 120) * 1000) * 0.82) : 1;
      live.map = Math.round(map);
      live.maf = Math.round(rho * 0.002 * (rpm / 120) * 1000 * 0.85 * mafScale * 100) / 100;
      live.timing = Math.round(thr >= 90 ? 18 : speed < 3 ? 12 : 30);
    }
  }

  private thermalStep(): number {
    const th = this.thermal!;
    const cfg = { stuckOpen: false, fanWorks: true, radiatorEff: 1, openC: 88, ...this.scenario.cooling };
    const now = Date.now();
    let dtMin = (((now - th.last) / 1000) * th.accel) / 60;
    th.last = now;
    const amb = 22;
    while (dtMin > 0) {
      const step = Math.min(dtMin, 0.05);
      dtMin -= step;
      const drive = this.phase === "drive";
      const heat = (drive ? 2.2 : 1) + (th.ac ? 0.4 : 0);
      if (cfg.fanWorks) {
        if (th.T >= 97) th.fanOn = true;
        else if (th.T <= 92) th.fanOn = false;
      } else th.fanOn = false;
      const f = cfg.stuckOpen ? 2.2 : Math.max(0, Math.min(1, (th.T - cfg.openC) / 6));
      const air = drive ? 2.5 : th.fanOn || th.ac ? 2 : 0.6;
      const cool = cfg.radiatorEff * f * air * 5.6 * ((th.T - amb) / 60);
      th.T = Math.min(118, th.T + (heat * 6 - cool) * step);
    }
    return Math.round(th.T * 10) / 10;
  }
  private cleared = false;
  public latencyMs = 15;
  private headers = false;
  private header = "7DF";
  private cp = "18";
  private clearedEcus = new Set<number>();
  /** actuator tests the mechanic ran, for tests and UI feedback */
  public actuatorLog: string[] = [];

  constructor(public scenario: Scenario, seed = 42) {
    this.name = "محاكي: " + scenario.name;
    this.rnd = mulberry32(seed);
  }

  /** for tests: override the clock */
  public now: () => number = () => Date.now() - this.start;

  onData(cb: (s: string) => void) {
    this.listeners.push(cb);
  }
  async close() {}

  async write(text: string) {
    const cmd = text.replace(/\s|\r/g, "").toUpperCase();
    const reply = this.respond(cmd);
    const emit = () => this.listeners.forEach((l) => l(reply + "\r\r>"));
    if (this.latencyMs > 0) setTimeout(emit, this.latencyMs);
    else queueMicrotask(emit);
  }

  get ecus(): SimEcu[] {
    const sc = this.scenario;
    return (
      sc.ecus ?? [
        { short: "ECM", req: 0x7e0, res: 0x7e8, partNumber: "SIM-ECM-01", swVersion: "0001", systemName: "ENGINE" },
        { short: "TCM", req: 0x7e1, res: 0x7e9, partNumber: "SIM-TCM-01", swVersion: "0001", systemName: "GEARBOX" },
      ]
    );
  }

  private ecuDtcs(e: SimEcu): { code: string; ftb: number; status: number }[] {
    if (this.clearedEcus.has(e.req)) return [];
    if (e.dtcs) return e.dtcs.map((d) => ({ code: d.code, ftb: d.ftb ?? 0, status: d.status ?? 0x09 }));
    if (e.short !== "ECM" || this.cleared) return [];
    return [
      ...this.scenario.stored.map((code) => ({ code, ftb: 0, status: 0x0b })),
      ...this.scenario.pending.filter((c) => !this.scenario.stored.includes(c)).map((code) => ({ code, ftb: 0, status: 0x04 })),
    ];
  }

  /** UDS service handler for one ECU. Returns the response payload or null for silence. */
  private uds(e: SimEcu, req: number[]): number[] | null {
    const sid = req[0];
    const nrc = (c: number) => [0x7f, sid, c];
    switch (sid) {
      case 0x3e:
        return [0x7e, 0x00];
      case 0x10:
        return [0x50, req[1] ?? 1, 0x00, 0x32, 0x01, 0xf4];
      case 0x22: {
        const did = (req[1] << 8) | req[2];
        const vin = e.vin ?? this.scenario.vin;
        const map: Record<number, number[] | undefined> = {
          0xf190: ascii(vin),
          0xf187: e.partNumber ? ascii(e.partNumber) : undefined,
          0xf189: e.swVersion ? ascii(e.swVersion) : undefined,
          0xf197: e.systemName ? ascii(e.systemName) : undefined,
          0xf18c: ascii("SN" + e.req.toString(16).toUpperCase() + vin.slice(-6)),
          ...e.dids,
        };
        const v = map[did];
        return v ? [0x62, req[1], req[2], ...v] : nrc(0x31);
      }
      case 0x19: {
        if (req[1] === 0x04) {
          const code = this.ecuDtcs(e).find((d) => {
            const [a, b] = encodeDtcBytes(d.code);
            return a === req[2] && b === req[3];
          });
          const src = e.dtcs?.find((d) => d.code === code?.code)?.snapshot;
          if (!code || !src) return nrc(0x31);
          const vals: number[] = [];
          let n = 0;
          if (src.rpm !== undefined) (vals.push(0xf4, 0x0c, ...u16(src.rpm * 4)), n++);
          if (src.coolant !== undefined) (vals.push(0xf4, 0x05, src.coolant + 40), n++);
          if (src.speed !== undefined) (vals.push(0xf4, 0x0d, src.speed), n++);
          if (src.km !== undefined) (vals.push(0xf4, 0xa6, ...u32(src.km * 10)), n++);
          return [0x59, 0x04, req[2], req[3], req[4], code.status, 0x01, n, ...vals];
        }
        if (req[1] !== 0x02) return nrc(0x12);
        const mask = req[2] ?? 0xff;
        const recs = this.ecuDtcs(e)
          .filter((d) => d.status & mask)
          .flatMap((d) => [...encodeDtcBytes(d.code), d.ftb, d.status]);
        return [0x59, 0x02, 0xff, ...recs];
      }
      case 0x14:
        this.clearedEcus.add(e.req);
        if (e.short === "ECM") this.cleared = true;
        return [0x54];
      case 0x2f: {
        const did = (req[1] << 8) | req[2];
        if (!e.actuators?.includes(did)) return nrc(0x31);
        this.actuatorLog.push(`${e.short}:${did.toString(16)}:${req.slice(3).map(hex).join("")}`);
        return [0x6f, req[1], req[2], ...req.slice(3)];
      }
      default:
        if (sid >= 0x01 && sid <= 0x0a && e.short === "ECM") {
          const r = this.respond(req.map(hex).join(""), true);
          if (r === "NO DATA") return null;
          const hexStr = r.includes(":") ? r.split("\r").filter((l) => l.includes(":")).map((l) => l.slice(2)).join("") : r;
          const bytes: number[] = [];
          for (let i = 0; i + 1 < hexStr.length; i += 2) bytes.push(parseInt(hexStr.slice(i, i + 2), 16));
          if (r.includes(":")) bytes.length = parseInt(r.split("\r")[0], 16);
          return bytes;
        }
        return nrc(0x11);
    }
  }

  private udsDispatch(cmd: string): string {
    const bytes: number[] = [];
    for (let i = 0; i + 1 < cmd.length; i += 2) bytes.push(parseInt(cmd.slice(i, i + 2), 16));
    const ext = this.header.length === 6;
    const reqId = ext ? (parseInt(this.cp, 16) << 24) | parseInt(this.header, 16) : parseInt(this.header, 16);
    const functional = ext ? (reqId & 0xffff00ff) === 0x18db00f1 : reqId === 0x7df;
    const lines: string[] = [];
    for (const e of this.ecus) {
      const eReq = e.req;
      if (!functional && eReq !== reqId) continue;
      if (functional && bytes[0] !== 0x3e && e.short !== "ECM" && !(bytes[0] >= 1 && bytes[0] <= 0x0a)) continue;
      if (functional && bytes[0] >= 1 && bytes[0] <= 0x0a && e.short !== "ECM") continue;
      const r = this.uds(e, bytes);
      if (r) lines.push(...isoTpFrames(e.res, ext, r));
    }
    return lines.length ? lines.join("\r") : "NO DATA";
  }

  private respond(cmd: string, internal = false): string {
    const sc = this.scenario;
    if (cmd === "ATZ") {
      this.headers = false;
      this.header = "7DF";
      return "ELM327 v1.5";
    }
    if (cmd === "ATH1") {
      this.headers = true;
      return "OK";
    }
    if (cmd === "ATH0") {
      this.headers = false;
      return "OK";
    }
    if (cmd.startsWith("ATSH")) {
      this.header = cmd.slice(4);
      return "OK";
    }
    if (cmd.startsWith("ATCP")) {
      this.cp = cmd.slice(4);
      return "OK";
    }
    if (!internal && this.headers && /^[0-9A-F]+$/.test(cmd)) return this.udsDispatch(cmd);
    if (cmd === "ATRV") {
      const v = this.engineRunning ? (sc.live("idle", this.now(), this.rnd).moduleVoltage ?? 14) : sc.batteryOff;
      return v.toFixed(1) + "V";
    }
    if (cmd === "ATDPN") return "A6";
    if (cmd === "ATDP") return "AUTO, ISO 15765-4 (CAN 11/500)";
    if (cmd === "STI") return "STN2120 v5.6.19";
    if (cmd.startsWith("AT")) return "OK";
    const mode = cmd.slice(0, 2);
    const live = this.engineRunning ? sc.live(this.phase, this.now(), this.rnd) : { coolant: 30, iat: 28, baro: 100, map: 100, moduleVoltage: sc.batteryOff, fuelLevel: 55 };
    if (this.thermal && this.engineRunning) {
      live.coolant = this.thermalStep();
      live.iat = 22;
      live.runtime = 60;
    }
    if (this.road && this.engineRunning) this.roadValues(live);

    if (mode === "01") {
      const pid = parseInt(cmd.slice(2, 4), 16);
      if (pid % 0x20 === 0 && pid <= 0xc0) return "41" + hex(pid) + supportedBitmap(pid, live);
      if (pid === 0x01) {
        const codes = this.cleared ? 0 : sc.stored.length;
        const a = (codes > 0 ? 0x80 : 0) | codes;
        // continuous monitors supported, all complete; spark: catalyst, evap, o2, o2 heater supported
        const d = this.cleared ? 0x25 : 0x00;
        return "4101" + hex(a) + "07" + "65" + hex(d);
      }
      const data = encodeObdPid(pid, live);
      return data === null ? "NO DATA" : elmFormat("41" + hex(pid) + data);
    }
    if (mode === "02") {
      const pid = parseInt(cmd.slice(2, 4), 16);
      if (!sc.freeze || this.cleared) return pid === 2 ? "42020000" + "00" : "NO DATA";
      if (pid === 0x02) return "420200" + encodeDtc(sc.freeze.dtc);
      const def = PIDS.find((p) => p.pid === pid);
      const v = def ? sc.freeze.values[def.key] : undefined;
      if (!def || v === undefined) return "NO DATA";
      return "42" + hex(pid) + "00" + encodePid(def.key, v);
    }
    if (mode === "03" || mode === "07" || mode === "0A") {
      const list = this.cleared && mode !== "0A" ? [] : mode === "03" ? sc.stored : mode === "07" ? sc.pending : sc.permanent;
      const resp = hex(parseInt(mode, 16) + 0x40);
      const body = hex(list.length) + list.map(encodeDtc).join("");
      return elmFormat(resp + body);
    }
    if (mode === "04") {
      this.cleared = true;
      this.clearedEcus.add(0x7e0);
      return "44";
    }
    if (cmd === "0902") {
      const v = [...sc.vin].map((ch) => hex(ch.charCodeAt(0))).join("");
      const full = "4902" + "01" + v;
      return ["014", "0:" + full.slice(0, 12), "1:" + full.slice(12, 26), "2:" + full.slice(26, 40)].join("\r");
    }
    return "NO DATA";
  }
}
