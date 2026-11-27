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
  live: (phase: Phase, t: number, rnd: () => number) => Partial<Record<LiveKey, number>>;
}

const noise = (rnd: () => number, amp: number) => (rnd() - 0.5) * 2 * amp;
/** narrowband O2 sensor: square-ish wave around stoich */
const o2wave = (t: number, hz: number, lo = 0.1, hi = 0.85) => (Math.sin(t * 2 * Math.PI * hz) > 0 ? hi : lo);

function base(phase: Phase, t: number, rnd: () => number, o: { trimIdle?: number; trimHigh?: number; mafScale?: number; rpmJitter?: number; coolant?: number; volts?: number; catRatio?: number; upHz?: number } = {}) {
  const high = phase === "high" || phase === "o2";
  const rpm = (high ? 2500 : 750) + noise(rnd, o.rpmJitter ?? 12);
  const trim = high ? o.trimHigh ?? 0 : o.trimIdle ?? 0;
  const ltft = trim * 0.75;
  const stft = trim * 0.25 + noise(rnd, 2.5);
  const map = high ? 36 : 31;
  const iat = 30;
  // true airflow from speed density with VE 0.8
  const rho = (map * 1000) / (287.05 * (iat + 273.15));
  const trueMaf = rho * (2.0 / 1000) * (rpm / 120) * 1000 * (high ? 0.82 : 0.75);
  const up = o2wave(t / 1000, o.upHz ?? 1.2) + noise(rnd, 0.04);
  const cr = o.catRatio ?? 0.08;
  const down = 0.65 + (up - 0.47) * cr + noise(rnd, 0.015);
  return {
    rpm,
    speed: 0,
    load: high ? 28 : 22 + noise(rnd, 1),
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
    default:
      return hex(v);
  }
}

function supportedBitmap(base: number, live: Partial<Record<LiveKey, number>>): string {
  const pids = new Set<number>([0x01, 0x20, 0x40]);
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
  private cleared = false;
  public latencyMs = 15;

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

  private respond(cmd: string): string {
    const sc = this.scenario;
    if (cmd === "ATZ") return "ELM327 v1.5";
    if (cmd === "ATRV") {
      const v = this.engineRunning ? (sc.live("idle", this.now(), this.rnd).moduleVoltage ?? 14) : sc.batteryOff;
      return v.toFixed(1) + "V";
    }
    if (cmd === "ATDPN") return "A6";
    if (cmd === "ATDP") return "AUTO, ISO 15765-4 (CAN 11/500)";
    if (cmd.startsWith("AT")) return "OK";
    const mode = cmd.slice(0, 2);
    const live = this.engineRunning ? sc.live(this.phase, this.now(), this.rnd) : { coolant: 30, iat: 28, baro: 100, map: 100, moduleVoltage: sc.batteryOff, fuelLevel: 55 };

    if (mode === "01") {
      const pid = parseInt(cmd.slice(2, 4), 16);
      if (pid === 0x00 || pid === 0x20 || pid === 0x40) return "41" + hex(pid) + supportedBitmap(pid, live);
      if (pid === 0x01) {
        const codes = this.cleared ? 0 : sc.stored.length;
        const a = (codes > 0 ? 0x80 : 0) | codes;
        // continuous monitors supported, all complete; spark: catalyst, evap, o2, o2 heater supported
        const d = this.cleared ? 0x25 : 0x00;
        return "4101" + hex(a) + "07" + "65" + hex(d);
      }
      const def = PIDS.find((p) => p.pid === pid);
      if (!def) return "NO DATA";
      const v = live[def.key];
      if (v === undefined) return "NO DATA";
      return "41" + hex(pid) + encodePid(def.key, v);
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
      const full = resp + body;
      if (full.length / 2 <= 7) return full;
      // ISO-TP multi-frame formatting as a real ELM327 prints it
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
    if (mode === "04") {
      this.cleared = true;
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
