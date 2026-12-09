/**
 * UDS (ISO 14229) over ISO-TP (ISO 15765-2) through an ELM327/STN adapter.
 * Used to reach every ECU in the car (engine, gearbox, ABS, airbag, cluster, BCM…),
 * not only the OBD emissions ECU.
 *
 * The adapter runs with headers ON so every reply line carries the CAN ID of the ECU that sent it;
 * we reassemble ISO-TP frames ourselves.
 */
import type { Elm327 } from "./elm327";
import { decodeDtc } from "./dtc";

export interface EcuAddr {
  /** request CAN ID (tester → ECU) */
  req: number;
  /** response CAN ID (ECU → tester) */
  res: number;
  /** 29-bit identifiers */
  ext?: boolean;
}

export interface UdsReply {
  id: number;
  data: number[];
}

export const NRC: Record<number, string> = {
  0x10: "رفض عام",
  0x11: "الخدمة غير مدعومة",
  0x12: "الوظيفة الفرعية غير مدعومة",
  0x13: "طول رسالة خاطئ",
  0x22: "الشروط غير متوفرة",
  0x31: "المعرّف خارج النطاق",
  0x33: "الحماية مفعّلة (Security Access)",
  0x78: "الرد قيد التحضير",
  0x7e: "غير مدعوم في هذه الجلسة",
  0x7f: "الخدمة غير مدعومة في هذه الجلسة",
};

/**
 * Parse adapter output printed with headers ON (ATH1, ATS0) into complete ISO-TP payloads per CAN ID.
 * 11-bit lines: "7E8 03 41 0C 1A" → "7E803410C1A"; 29-bit lines: "18DAF110 03 ...".
 */
export function parseCanFrames(raw: string, ext: boolean): UdsReply[] {
  const idLen = ext ? 8 : 3;
  const partial = new Map<number, { total: number; data: number[] }>();
  const done: UdsReply[] = [];
  const lines = raw
    .replace(/>/g, "")
    .split(/[\r\n]+/)
    .map((l) => l.replace(/\s+/g, "").toUpperCase())
    .filter((l) => /^[0-9A-F]+$/.test(l) && l.length > idLen + 1);
  for (const line of lines) {
    const id = parseInt(line.slice(0, idLen), 16);
    const bytes: number[] = [];
    for (let i = idLen; i + 1 < line.length; i += 2) bytes.push(parseInt(line.slice(i, i + 2), 16));
    const pci = bytes[0] >> 4;
    if (pci === 0) {
      const len = bytes[0] & 0x0f;
      done.push({ id, data: bytes.slice(1, 1 + len) });
    } else if (pci === 1) {
      const total = ((bytes[0] & 0x0f) << 8) | bytes[1];
      partial.set(id, { total, data: bytes.slice(2) });
    } else if (pci === 2) {
      const p = partial.get(id);
      if (!p) continue;
      p.data.push(...bytes.slice(1));
      if (p.data.length >= p.total) {
        done.push({ id, data: p.data.slice(0, p.total) });
        partial.delete(id);
      }
    }
  }
  return done;
}

const hx = (n: number, w = 2) => n.toString(16).toUpperCase().padStart(w, "0");

export class UdsClient {
  private active = false;
  private current: EcuAddr | null = null;

  constructor(private elm: Elm327) {}

  get ext() {
    return this.elm.is29bit;
  }

  async enter() {
    if (this.active) return;
    for (const c of ["ATH1", "ATS0", "ATCAF1", "ATAL"]) await this.elm.send(c);
    this.active = true;
    this.current = null;
  }

  /** Restore plain OBD-II mode so the rest of the app keeps working. */
  async exit() {
    if (!this.active) return;
    for (const c of ["ATFCSM0", "ATAR", "ATCRA", "ATST32", "ATH0", this.ext ? "ATSHDB33F1" : "ATSH7DF"]) await this.elm.send(c);
    if (this.ext) await this.elm.send("ATCP18");
    this.active = false;
    this.current = null;
  }

  private async target(ecu: EcuAddr) {
    if (this.current && this.current.req === ecu.req && this.current.res === ecu.res) return;
    if (ecu.ext) {
      await this.elm.send("ATCP" + hx((ecu.req >>> 24) & 0xff));
      await this.elm.send("ATSH" + hx(ecu.req & 0xffffff, 6));
      await this.elm.send("ATCRA" + hx(ecu.res, 8));
      await this.elm.send("ATFCSH" + hx(ecu.req, 8));
    } else {
      await this.elm.send("ATSH" + hx(ecu.req, 3));
      await this.elm.send("ATCRA" + hx(ecu.res, 3));
      await this.elm.send("ATFCSH" + hx(ecu.req, 3));
    }
    await this.elm.send("ATFCSD300000");
    await this.elm.send("ATFCSM1");
    this.current = ecu;
  }

  /** Send one UDS request to one ECU; returns the positive or negative response payload. */
  async request(ecu: EcuAddr, payload: number[], timeoutMs = 3000): Promise<number[] | null> {
    await this.enter();
    await this.target(ecu);
    const cmd = payload.map((b) => hx(b)).join("");
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = await this.elm.send(cmd, timeoutMs);
      if (/NO DATA|ERROR|STOPPED|\?/.test(raw) && !/[0-9A-F]{6,}/.test(raw)) return null;
      const replies = parseCanFrames(raw, !!ecu.ext).filter((r) => r.id === ecu.res);
      const final = replies.find((r) => !(r.data[0] === 0x7f && r.data[2] === 0x78));
      if (final) return final.data;
      if (replies.length) {
        await new Promise((r) => setTimeout(r, 400)); // response pending: ask again
        continue;
      }
      return null;
    }
    return null;
  }

  /** ReadDataByIdentifier (0x22). Returns the data bytes or null. */
  async readDid(ecu: EcuAddr, did: number): Promise<number[] | null> {
    const r = await this.request(ecu, [0x22, did >> 8, did & 0xff]);
    if (!r || r[0] !== 0x62 || r[1] !== did >> 8 || r[2] !== (did & 0xff)) return null;
    return r.slice(3);
  }

  /** ReadDTCInformation (0x19 02 mask). */
  async readDtcs(ecu: EcuAddr, mask = 0xff): Promise<UdsDtc[] | null> {
    const r = await this.request(ecu, [0x19, 0x02, mask]);
    if (!r) return null;
    if (r[0] === 0x7f) return null;
    if (r[0] !== 0x59) return null;
    return parseUdsDtcs(r.slice(3));
  }

  async clearDtcs(ecu: EcuAddr): Promise<boolean> {
    const r = await this.request(ecu, [0x14, 0xff, 0xff, 0xff], 6000);
    return !!r && r[0] === 0x54;
  }

  /** InputOutputControlByIdentifier (0x2F) — actuator test. Caller MUST have the mechanic's confirmation. */
  async ioControl(ecu: EcuAddr, did: number, control: number[]): Promise<number[] | null> {
    return this.request(ecu, [0x2f, did >> 8, did & 0xff, ...control]);
  }

  /** Find ECUs that answer TesterPresent. Calls onProgress(0..1). */
  async discover(candidates: EcuAddr[], onProgress?: (f: number, found: number) => void, cancelled?: () => boolean): Promise<EcuAddr[]> {
    await this.enter();
    await this.elm.send("ATST10"); // ~64 ms per silent address
    const found: EcuAddr[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < candidates.length; i++) {
      if (cancelled?.()) break;
      const c = candidates[i];
      if (seen.has(c.req)) continue;
      // accept any reply in the diagnostic range so we learn the real response ID
      this.current = null;
      if (c.ext) {
        await this.elm.send("ATCP" + hx((c.req >>> 24) & 0xff));
        await this.elm.send("ATSH" + hx(c.req & 0xffffff, 6));
        await this.elm.send("ATCF18DAF100");
        await this.elm.send("ATCM1FFFFF00");
      } else {
        await this.elm.send("ATSH" + hx(c.req, 3));
        await this.elm.send("ATCF700");
        await this.elm.send("ATCM700");
      }
      const raw = await this.elm.send("3E00", 1500);
      const replies = parseCanFrames(raw, !!c.ext).filter((r) => (r.data[0] === 0x7e || (r.data[0] === 0x7f && r.data[1] === 0x3e)) && r.id !== c.req);
      for (const r of replies) {
        if (found.some((f) => f.res === r.id)) continue;
        found.push({ req: c.req, res: r.id, ext: c.ext });
        seen.add(c.req);
      }
      onProgress?.((i + 1) / candidates.length, found.length);
    }
    await this.elm.send("ATAR");
    await this.elm.send("ATST32");
    this.current = null;
    return found;
  }
}

export interface UdsDtc {
  code: string;
  /** failure type byte (ISO 15031-6 / SAE J2012-DA) */
  ftb: number;
  status: number;
  confirmed: boolean;
  pending: boolean;
  active: boolean;
  mil: boolean;
}

export function parseUdsDtcs(bytes: number[]): UdsDtc[] {
  const out: UdsDtc[] = [];
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    const [a, b, ftb, st] = bytes.slice(i, i + 4);
    if (a === 0 && b === 0 && ftb === 0) continue;
    out.push({
      code: decodeDtc(a, b),
      ftb,
      status: st,
      active: (st & 0x01) !== 0,
      pending: (st & 0x04) !== 0,
      confirmed: (st & 0x08) !== 0,
      mil: (st & 0x80) !== 0,
    });
  }
  return out;
}

/** Common failure-type bytes, Arabic. */
export const FTB: Record<number, string> = {
  0x00: "",
  0x01: "خلل كهربائي عام",
  0x11: "قصر إلى الأرضي",
  0x12: "قصر إلى الموجب",
  0x13: "دائرة مفتوحة",
  0x14: "قصر إلى الأرضي أو دائرة مفتوحة",
  0x15: "قصر إلى الموجب أو دائرة مفتوحة",
  0x16: "جهد الدائرة أقل من الحد",
  0x17: "جهد الدائرة أعلى من الحد",
  0x1c: "جهد الدائرة خارج النطاق",
  0x21: "إشارة منخفضة جدًا",
  0x22: "إشارة مرتفعة جدًا",
  0x29: "إشارة غير صالحة",
  0x2f: "إشارة غير منتظمة",
  0x31: "لا توجد إشارة",
  0x54: "معايرة مفقودة",
  0x55: "غير مكوَّد/غير مبرمج",
  0x62: "عدم تطابق بين إشارتين",
  0x64: "إشارة غير منطقية",
  0x71: "مشغّل عالق",
  0x72: "مشغّل عالق مفتوحًا",
  0x73: "مشغّل عالق مغلقًا",
  0x77: "الموضع المطلوب غير قابل للتحقيق",
  0x87: "رسالة مفقودة",
  0x92: "الأداء أو الاستجابة غير صحيحة",
  0x96: "عطل داخلي في المكوّن",
  0x98: "حرارة المكوّن أو النظام مرتفعة",
};

/** Standard identification DIDs (ISO 14229-1 Annex C). */
export const ID_DIDS = {
  vin: 0xf190,
  partNumber: 0xf187,
  swNumber: 0xf188,
  swVersion: 0xf189,
  supplier: 0xf18a,
  serial: 0xf18c,
  hwNumber: 0xf191,
  hwVersion: 0xf193,
  systemName: 0xf197,
} as const;

export function didAscii(b: number[] | null): string | null {
  if (!b) return null;
  const s = b
    .filter((x) => x >= 0x20 && x < 0x7f)
    .map((x) => String.fromCharCode(x))
    .join("")
    .trim();
  return s || null;
}

/**
 * Snapshot (freeze-frame) DIDs we can decode. 0xF4xx = OBD PID mapped to a DID (ISO 27145 / WWH-OBD),
 * same length and scaling as the Mode 01 PID. Unknown DIDs stop the decoding (their length is unknown)
 * and the rest is kept as raw hex.
 */
export const SNAPSHOT_DIDS: Record<number, { len: number; name: string; fr: string; unit: string; decode: (b: number[]) => number; odometer?: boolean }> = {
  0xf404: { len: 1, name: "حمل المحرك", fr: "Charge", unit: "%", decode: (b) => Math.round((b[0] * 100) / 255) },
  0xf405: { len: 1, name: "حرارة المحرك", fr: "Temp. moteur", unit: "°C", decode: (b) => b[0] - 40 },
  0xf40b: { len: 1, name: "ضغط المشعب", fr: "Pression collecteur", unit: "kPa", decode: (b) => b[0] },
  0xf40c: { len: 2, name: "الدورات", fr: "Régime", unit: "rpm", decode: (b) => Math.round((b[0] * 256 + b[1]) / 4) },
  0xf40d: { len: 1, name: "السرعة", fr: "Vitesse", unit: "km/h", decode: (b) => b[0] },
  0xf40f: { len: 1, name: "حرارة الهواء", fr: "Temp. air", unit: "°C", decode: (b) => b[0] - 40 },
  0xf411: { len: 1, name: "الخانق", fr: "Papillon", unit: "%", decode: (b) => Math.round((b[0] * 100) / 255) },
  0xf421: { len: 2, name: "المسافة مع لمبة المحرك", fr: "Distance MIL", unit: "km", decode: (b) => b[0] * 256 + b[1] },
  0xf431: { len: 2, name: "المسافة منذ المسح", fr: "Distance depuis effacement", unit: "km", decode: (b) => b[0] * 256 + b[1] },
  0xf442: { len: 2, name: "الجهد", fr: "Tension", unit: "V", decode: (b) => Math.round((b[0] * 256 + b[1]) / 100) / 10 },
  0xf446: { len: 1, name: "حرارة الجو", fr: "Temp. ext.", unit: "°C", decode: (b) => b[0] - 40 },
  0xf4a6: { len: 4, name: "الكيلومتراج", fr: "Kilométrage", unit: "km", decode: (b) => Math.round((((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]) / 10), odometer: true },
  0xdd01: { len: 3, name: "الكيلومتراج", fr: "Kilométrage", unit: "km", decode: (b) => (b[0] << 16) + (b[1] << 8) + b[2], odometer: true },
};

export interface SnapshotValue {
  did: number;
  name: string;
  fr: string;
  unit: string;
  value: number;
  odometer?: boolean;
}

export interface DtcSnapshot {
  record: number;
  values: SnapshotValue[];
  /** bytes we could not decode (unknown DID) */
  rawRest?: string;
}

/** Parse a 0x59 0x04 response payload (after 59 04 DTC[3] status). */
export function parseSnapshots(bytes: number[]): DtcSnapshot[] {
  const out: DtcSnapshot[] = [];
  let i = 0;
  while (i + 1 < bytes.length) {
    const record = bytes[i];
    const count = bytes[i + 1];
    i += 2;
    const snap: DtcSnapshot = { record, values: [] };
    for (let n = 0; n < count && i + 1 < bytes.length; n++) {
      const did = (bytes[i] << 8) | bytes[i + 1];
      const def = SNAPSHOT_DIDS[did];
      if (!def || i + 2 + def.len > bytes.length) {
        snap.rawRest = bytes.slice(i).map((b) => b.toString(16).padStart(2, "0")).join(" ");
        i = bytes.length;
        break;
      }
      const data = bytes.slice(i + 2, i + 2 + def.len);
      snap.values.push({ did, name: def.name, fr: def.fr, unit: def.unit, value: def.decode(data), odometer: def.odometer });
      i += 2 + def.len;
    }
    out.push(snap);
  }
  return out;
}

export function dtcToBytes(code: string): [number, number] {
  const letter = "PCBU".indexOf(code[0]);
  return [(letter << 6) | (parseInt(code[1], 16) << 4) | parseInt(code[2], 16), parseInt(code.slice(3, 5), 16)];
}

export async function readSnapshot(uds: UdsClient, ecu: EcuAddr, dtc: UdsDtc): Promise<DtcSnapshot[] | null> {
  const [a, b] = dtcToBytes(dtc.code);
  const r = await uds.request(ecu, [0x19, 0x04, a, b, dtc.ftb, 0xff]);
  if (!r || r[0] !== 0x59 || r[1] !== 0x04) return null;
  const snaps = parseSnapshots(r.slice(6));
  return snaps.length ? snaps : null;
}
