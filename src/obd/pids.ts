/** SAE J1979 Mode 01 PIDs that matter for diagnosis, with decoders. */
export interface PidDef {
  pid: number;
  key: LiveKey;
  name: string;
  unit: string;
  bytes: number;
  decode: (b: number[]) => number;
  min?: number;
  max?: number;
  diesel?: boolean;
}

export type LiveKey =
  | "load"
  | "coolant"
  | "stft1"
  | "ltft1"
  | "stft2"
  | "ltft2"
  | "fuelPressure"
  | "map"
  | "rpm"
  | "speed"
  | "timing"
  | "iat"
  | "maf"
  | "throttle"
  | "o2b1s1"
  | "o2b1s2"
  | "o2b2s1"
  | "runtime"
  | "fuelLevel"
  | "baro"
  | "moduleVoltage"
  | "ambient"
  | "oilTemp"
  | "odometer"
  | "railPressure"
  | "railCmd"
  | "railAct"
  | "boostCmd"
  | "boostAct"
  | "egrCmd"
  | "egrError"
  | "dpfDelta"
  | "distMil"
  | "distSinceClear"
  | "fuelRate";

const pct = (b: number[]) => (b[0] * 100) / 255;
const trim = (b: number[]) => ((b[0] - 128) * 100) / 128;
const temp = (b: number[]) => b[0] - 40;
const o2v = (b: number[]) => b[0] / 200;

export const PIDS: PidDef[] = [
  { pid: 0x04, key: "load", name: "حمل المحرك", unit: "%", bytes: 1, decode: pct, min: 0, max: 100 },
  { pid: 0x05, key: "coolant", name: "حرارة سائل التبريد", unit: "°C", bytes: 1, decode: temp, min: -40, max: 130 },
  { pid: 0x06, key: "stft1", name: "تصحيح الوقود القصير - بنك 1", unit: "%", bytes: 1, decode: trim, min: -25, max: 25 },
  { pid: 0x07, key: "ltft1", name: "تصحيح الوقود الطويل - بنك 1", unit: "%", bytes: 1, decode: trim, min: -25, max: 25 },
  { pid: 0x08, key: "stft2", name: "تصحيح الوقود القصير - بنك 2", unit: "%", bytes: 1, decode: trim, min: -25, max: 25 },
  { pid: 0x09, key: "ltft2", name: "تصحيح الوقود الطويل - بنك 2", unit: "%", bytes: 1, decode: trim, min: -25, max: 25 },
  { pid: 0x0a, key: "fuelPressure", name: "ضغط الوقود", unit: "kPa", bytes: 1, decode: (b) => b[0] * 3 },
  { pid: 0x0b, key: "map", name: "ضغط مشعب السحب MAP", unit: "kPa", bytes: 1, decode: (b) => b[0], min: 0, max: 110 },
  { pid: 0x0c, key: "rpm", name: "دورات المحرك", unit: "rpm", bytes: 2, decode: (b) => (b[0] * 256 + b[1]) / 4, min: 0, max: 7000 },
  { pid: 0x0d, key: "speed", name: "السرعة", unit: "km/h", bytes: 1, decode: (b) => b[0], min: 0, max: 220 },
  { pid: 0x0e, key: "timing", name: "توقيت الشرارة", unit: "°", bytes: 1, decode: (b) => b[0] / 2 - 64, min: -10, max: 50 },
  { pid: 0x0f, key: "iat", name: "حرارة هواء السحب", unit: "°C", bytes: 1, decode: temp, min: -40, max: 90 },
  { pid: 0x10, key: "maf", name: "حساس كتلة الهواء MAF", unit: "g/s", bytes: 2, decode: (b) => (b[0] * 256 + b[1]) / 100, min: 0, max: 200 },
  { pid: 0x11, key: "throttle", name: "فتحة الخانق", unit: "%", bytes: 1, decode: pct, min: 0, max: 100 },
  { pid: 0x14, key: "o2b1s1", name: "حساس الأكسجين الأمامي B1S1", unit: "V", bytes: 2, decode: o2v, min: 0, max: 1.1 },
  { pid: 0x15, key: "o2b1s2", name: "حساس الأكسجين الخلفي B1S2", unit: "V", bytes: 2, decode: o2v, min: 0, max: 1.1 },
  { pid: 0x18, key: "o2b2s1", name: "حساس الأكسجين الأمامي B2S1", unit: "V", bytes: 2, decode: o2v, min: 0, max: 1.1 },
  { pid: 0x1f, key: "runtime", name: "زمن التشغيل", unit: "s", bytes: 2, decode: (b) => b[0] * 256 + b[1] },
  { pid: 0x2f, key: "fuelLevel", name: "مستوى الوقود", unit: "%", bytes: 1, decode: pct, min: 0, max: 100 },
  { pid: 0x33, key: "baro", name: "الضغط الجوي", unit: "kPa", bytes: 1, decode: (b) => b[0] },
  { pid: 0x42, key: "moduleVoltage", name: "جهد وحدة التحكم", unit: "V", bytes: 2, decode: (b) => (b[0] * 256 + b[1]) / 1000, min: 8, max: 16 },
  { pid: 0x46, key: "ambient", name: "حرارة الجو", unit: "°C", bytes: 1, decode: temp },
  { pid: 0x5c, key: "oilTemp", name: "حرارة الزيت", unit: "°C", bytes: 1, decode: temp, min: -40, max: 150 },
  // ---- diesel / newer standard PIDs ----
  { pid: 0x23, key: "railPressure", name: "ضغط الريل (Rail)", unit: "bar", bytes: 2, decode: (b) => ((b[0] * 256 + b[1]) * 10) / 100, min: 0, max: 2000, diesel: true },
  { pid: 0x6d, key: "railCmd", name: "ضغط الريل المطلوب", unit: "bar", bytes: 11, decode: (b) => ((b[1] * 256 + b[2]) * 10) / 100, min: 0, max: 2000, diesel: true },
  { pid: 0x6d, key: "railAct", name: "ضغط الريل الفعلي", unit: "bar", bytes: 11, decode: (b) => ((b[3] * 256 + b[4]) * 10) / 100, min: 0, max: 2000, diesel: true },
  { pid: 0x70, key: "boostCmd", name: "ضغط التيربو المطلوب", unit: "kPa", bytes: 10, decode: (b) => (b[1] * 256 + b[2]) * 0.03125, min: 80, max: 280, diesel: true },
  { pid: 0x70, key: "boostAct", name: "ضغط التيربو الفعلي", unit: "kPa", bytes: 10, decode: (b) => (b[3] * 256 + b[4]) * 0.03125, min: 80, max: 280, diesel: true },
  { pid: 0x2c, key: "egrCmd", name: "فتحة EGR المطلوبة", unit: "%", bytes: 1, decode: pct, min: 0, max: 100, diesel: true },
  { pid: 0x2d, key: "egrError", name: "خطأ EGR (فعلي-مطلوب)", unit: "%", bytes: 1, decode: trim, min: -100, max: 100, diesel: true },
  { pid: 0x7a, key: "dpfDelta", name: "فرق ضغط فلتر DPF", unit: "kPa", bytes: 7, decode: (b) => signed16(b[1], b[2]) * 0.01, min: 0, max: 30, diesel: true },
  { pid: 0x21, key: "distMil", name: "المسافة مع لمبة المحرك مضاءة", unit: "km", bytes: 2, decode: (b) => b[0] * 256 + b[1] },
  { pid: 0x31, key: "distSinceClear", name: "المسافة منذ مسح الأكواد", unit: "km", bytes: 2, decode: (b) => b[0] * 256 + b[1] },
  { pid: 0x5e, key: "fuelRate", name: "استهلاك الوقود اللحظي", unit: "L/h", bytes: 2, decode: (b) => (b[0] * 256 + b[1]) / 20, min: 0, max: 30 },
  { pid: 0xa6, key: "odometer", name: "عداد المسافة (OBD)", unit: "km", bytes: 4, decode: (b) => (((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]) / 10 },
];

function signed16(a: number, b: number) {
  const v = a * 256 + b;
  return v > 0x7fff ? v - 0x10000 : v;
}

export const PID_BY_KEY: Record<LiveKey, PidDef> = Object.fromEntries(PIDS.map((p) => [p.key, p])) as Record<LiveKey, PidDef>;

export function pidHex(pid: number): string {
  return pid.toString(16).toUpperCase().padStart(2, "0");
}

/** Decode a "supported PIDs" bitmap response (PID 00/20/40...) into PID numbers. */
export function decodeSupported(base: number, bytes: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 32; i++) {
    const byte = bytes[Math.floor(i / 8)] ?? 0;
    if (byte & (0x80 >> i % 8)) out.push(base + i + 1);
  }
  return out;
}

export interface MonitorStatus {
  milOn: boolean;
  dtcCount: number;
  /** readiness monitor name -> complete? (only monitors that are supported) */
  monitors: { name: string; complete: boolean }[];
}

/** Decode Mode 01 PID 01 (monitor status since DTCs cleared). */
export function decodeMonitorStatus(b: number[]): MonitorStatus {
  const [A, B, C, D] = b;
  const milOn = (A & 0x80) !== 0;
  const dtcCount = A & 0x7f;
  const monitors: { name: string; complete: boolean }[] = [];
  const cont: [number, string][] = [
    [0, "مراقبة الاحتراق (Misfire)"],
    [1, "نظام الوقود"],
    [2, "المكونات الشاملة"],
  ];
  for (const [bit, name] of cont) {
    if (B & (1 << bit)) monitors.push({ name, complete: (B & (1 << (bit + 4))) === 0 });
  }
  const spark = (B & 0x08) === 0;
  const nonCont: [number, string][] = spark
    ? [
        [0, "المحفز (Catalyst)"],
        [1, "المحفز المسخن"],
        [2, "نظام EVAP"],
        [3, "الهواء الثانوي"],
        [4, "تكييف A/C"],
        [5, "حساس الأكسجين"],
        [6, "سخان حساس الأكسجين"],
        [7, "نظام EGR/VVT"],
      ]
    : [
        [0, "محفز NMHC"],
        [1, "NOx/SCR"],
        [3, "ضغط التيربو"],
        [5, "حساس العادم"],
        [6, "فلتر الجزيئات DPF"],
        [7, "EGR/VVT"],
      ];
  for (const [bit, name] of nonCont) {
    if (C & (1 << bit)) monitors.push({ name, complete: (D & (1 << bit)) === 0 });
  }
  return { milOn, dtcCount, monitors };
}
