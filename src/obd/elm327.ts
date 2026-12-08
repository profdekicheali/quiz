import type { Transport } from "./transport";
import { PIDS, PID_BY_KEY, decodeMonitorStatus, decodeSupported, pidHex, type LiveKey, type MonitorStatus } from "./pids";
import { parseDtcResponse } from "./dtc";

export type LiveValues = Partial<Record<LiveKey, number>>;

/** Split an ELM327 reply into hex byte arrays, one per ECU frame, joining ISO-TP multi-frame replies. */
export function parseHexFrames(raw: string): number[][] {
  const lines = raw
    .replace(/>/g, "")
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(SEARCHING|BUS INIT|OK|\?)/i.test(l));

  const multi = lines.filter((l) => /^[0-9A-F]:/i.test(l));
  if (multi.length > 0) {
    // CAN multi-frame: optional byte count line, then "0:..." "1:..."
    const countLine = lines.find((l) => /^[0-9A-F]{3}$/i.test(l));
    const total = countLine ? parseInt(countLine, 16) : Infinity;
    const hex = multi.map((l) => l.slice(2).replace(/\s+/g, "")).join("");
    const bytes = toBytes(hex);
    return [bytes.slice(0, Number.isFinite(total) ? total : bytes.length)];
  }
  return lines
    .map((l) => l.replace(/\s+/g, ""))
    .filter((l) => /^[0-9A-F]+$/i.test(l))
    .map(toBytes);
}

function toBytes(hex: string): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

const NO_DATA = /NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS ERROR|STOPPED|ERROR/i;

export class Elm327 {
  private buffer = "";
  private pending: { resolve: (s: string) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  public protocol = "";
  public isCan = true;
  public supported = new Set<number>();
  public log: string[] = [];
  public protocolNum = "";
  /** adapter chip identification: "STN…" on genuine OBDLink/STN adapters, null on plain ELM327 */
  public chip: string | null = null;

  constructor(private transport: Transport) {
    transport.onData((chunk) => {
      this.buffer += chunk;
      if (this.buffer.includes(">") && this.pending) {
        const reply = this.buffer.slice(0, this.buffer.indexOf(">"));
        this.buffer = this.buffer.slice(this.buffer.indexOf(">") + 1);
        const p = this.pending;
        this.pending = null;
        clearTimeout(p.timer);
        p.resolve(reply);
      }
    });
  }

  get transportKind() {
    return this.transport.kind;
  }
  get transportName() {
    return this.transport.name;
  }

  /** Send one command and wait for the '>' prompt. Commands are serialized. */
  send(cmd: string, timeoutMs = 4000): Promise<string> {
    const run = () =>
      new Promise<string>((resolve) => {
        this.buffer = "";
        const timer = setTimeout(() => {
          this.pending = null;
          resolve("NO DATA");
        }, timeoutMs);
        this.pending = { resolve, timer };
        this.transport.write(cmd + "\r").catch(() => resolve("ERROR"));
      }).then((reply) => {
        const clean = reply.replace(new RegExp("^" + cmd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "").trim();
        this.log.push(`> ${cmd}\n${clean}`);
        if (this.log.length > 300) this.log.shift();
        return clean;
      });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async init(): Promise<{ elm: string; protocol: string; chip: string | null }> {
    const elm = await this.send("ATZ", 6000);
    for (const c of ["ATE0", "ATL0", "ATS0", "ATH0", "ATAT1", "ATSP0"]) await this.send(c);
    // STN chips (OBDLink, vLinker…) answer STI; clones answer "?"
    const sti = (await this.send("STI", 2000)).trim();
    this.chip = /STN|OBDLink/i.test(sti) ? sti : null;
    // Trigger protocol search
    await this.send("0100", 10000);
    const dp = await this.send("ATDPN");
    this.protocol = await this.send("ATDP");
    const num = dp.replace(/^A/i, "").trim();
    this.protocolNum = num;
    this.isCan = /^[6-9AB]$/i.test(num);
    await this.loadSupported();
    return { elm: elm.trim(), protocol: this.protocol, chip: this.chip };
  }

  private async loadSupported() {
    this.supported.clear();
    for (const base of [0x00, 0x20, 0x40, 0x60, 0x80, 0xa0]) {
      const frames = await this.query("01", base);
      if (!frames) break;
      decodeSupported(base, frames).forEach((p) => this.supported.add(p));
      if (!this.supported.has(base + 0x20)) break;
    }
  }

  /** Request mode+pid, return the data bytes after the echo header (first responding ECU). */
  async query(mode: string, pid: number): Promise<number[] | null> {
    const reply = await this.send(mode + pidHex(pid));
    if (NO_DATA.test(reply)) return null;
    const resMode = parseInt(mode, 16) + 0x40;
    for (const f of parseHexFrames(reply)) {
      const i = f.findIndex((b, idx) => b === resMode && f[idx + 1] === pid);
      if (i >= 0) return f.slice(i + 2);
    }
    return null;
  }

  isSupported(pid: number) {
    return this.supported.size === 0 || this.supported.has(pid);
  }

  async readLive(keys: LiveKey[]): Promise<LiveValues> {
    const out: LiveValues = {};
    const cache = new Map<number, number[] | null>();
    for (const k of keys) {
      const def = PID_BY_KEY[k];
      if (!this.isSupported(def.pid)) continue;
      if (!cache.has(def.pid)) cache.set(def.pid, await this.query("01", def.pid));
      const data = cache.get(def.pid);
      if (data && data.length >= Math.min(def.bytes, 1)) {
        const v = def.decode(data);
        if (Number.isFinite(v)) out[k] = round(v);
      }
    }
    return out;
  }

  async readFreezeFrame(): Promise<{ dtc: string | null; values: LiveValues }> {
    const values: LiveValues = {};
    const dtcBytes = await this.query("02", 0x02).catch(() => null);
    let dtc: string | null = null;
    if (dtcBytes && dtcBytes.length >= 2) {
      // response: 42 02 [frame] XX YY
      const pair = dtcBytes.length >= 3 ? dtcBytes.slice(1, 3) : dtcBytes.slice(0, 2);
      const codes = parseDtcResponse([0x43, ...pair], false);
      dtc = codes[0] ?? null;
    }
    if (!dtc) return { dtc: null, values };
    for (const def of PIDS.filter((p) => ["load", "coolant", "stft1", "ltft1", "rpm", "speed", "map", "maf", "iat", "throttle", "timing"].includes(p.key))) {
      const reply = await this.send("02" + pidHex(def.pid) + "00");
      if (NO_DATA.test(reply)) continue;
      for (const f of parseHexFrames(reply)) {
        const i = f.findIndex((b, idx) => b === 0x42 && f[idx + 1] === def.pid);
        if (i >= 0) {
          values[def.key] = round(def.decode(f.slice(i + 3)));
          break;
        }
      }
    }
    return { dtc, values };
  }

  async readDtcs(mode: "03" | "07" | "0A"): Promise<string[]> {
    const reply = await this.send(mode, 6000);
    if (NO_DATA.test(reply)) return [];
    const codes = new Set<string>();
    for (const f of parseHexFrames(reply)) parseDtcResponse(f, this.isCan).forEach((c) => codes.add(c));
    return [...codes];
  }

  async clearDtcs(): Promise<boolean> {
    const r = await this.send("04", 8000);
    return /44/.test(r);
  }

  async readMonitorStatus(): Promise<MonitorStatus | null> {
    const data = await this.query("01", 0x01);
    return data && data.length >= 4 ? decodeMonitorStatus(data) : null;
  }

  async readVin(): Promise<string | null> {
    const reply = await this.send("0902", 6000);
    if (NO_DATA.test(reply)) return null;
    const bytes = parseHexFrames(reply).flat();
    const start = bytes.findIndex((b, i) => b === 0x49 && bytes[i + 1] === 0x02);
    if (start < 0) return null;
    const vin = bytes
      .slice(start + 2)
      .filter((b) => b >= 0x30 && b <= 0x5a)
      .map((b) => String.fromCharCode(b))
      .join("");
    return vin.length >= 17 ? vin.slice(-17) : vin || null;
  }

  async readBatteryVoltage(): Promise<number | null> {
    const r = await this.send("ATRV");
    const m = r.match(/(\d+(?:\.\d+)?)\s*V?/i);
    return m ? parseFloat(m[1]) : null;
  }

  /** 29-bit CAN identifiers (ISO 15765-4 protocols 7 and 9) */
  get is29bit() {
    return /^[79]$/i.test(this.protocolNum);
  }

  async close() {
    await this.transport.close();
  }
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}
