/**
 * Manual entry: codes read with another tool (Launch, Autel…) plus a few values typed by the mechanic.
 * Builds a ScanData so the same analysis engine, report and workshop memory work without an adapter.
 */
import type { Sample, ScanData } from "./analysis/types";
import type { LiveValues } from "./obd/elm327";
import { analyze } from "./analysis/engine";
import { brandFromVin } from "./kb/brands";
import { workshop } from "./workshop";
import { saveReport, type SavedReport } from "./storage";

export interface ManualValues {
  trimIdle?: number;
  trimHigh?: number;
  coolantMax?: number;
  voltsRunning?: number;
  voltsOff?: number;
  idleRpm?: number;
  railCmd?: number;
  railAct?: number;
  boostCmd?: number;
  boostAct?: number;
}

export interface ManualInput {
  label?: string;
  vin?: string;
  fuel: "gasoline" | "diesel";
  displacementL: number;
  odometerKm?: number;
  codesText: string;
  values: ManualValues;
  symptoms: string[];
}

export interface ParsedCodes {
  stored: string[];
  pending: string[];
  modules: { ecu: string; code: string; confirmed: boolean }[];
}

const ENGINE_RE = /^(ecm|ecu|pcm|dme|dde|engine|moteur|motor|injection|محرك|المحرك|موتور)/i;
const PENDING_RE = /(pending|en attente|intermittent|sporadi|معلق|متقطع)/i;
const CODE_RE = /\b([PCBU])\s?([0-9A-F]{4})\b/gi;

function defaultEcu(letter: string): string {
  return letter === "C" ? "ABS/ESP" : letter === "B" ? "Carrosserie/Airbag" : letter === "U" ? "Réseau CAN" : "Moteur";
}

/**
 * Accepts free text: one code per line or many, optionally "ABS: C0040", "Airbag - B0001",
 * a "pending" word marks the line as pending. P-codes without a module go to the engine.
 */
export function parseManualCodes(text: string): ParsedCodes {
  const out: ParsedCodes = { stored: [], pending: [], modules: [] };
  const seen = new Set<string>();
  for (const raw of text.split(/\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([^:\-–]+?)\s*[:\-–]\s*(?=.*[PCBU]\s?[0-9A-F]{4})/i.exec(line);
    let ecu = m ? m[1].trim() : "";
    if (ecu && CODE_RE.test(ecu)) ecu = "";
    CODE_RE.lastIndex = 0;
    const pending = PENDING_RE.test(line);
    for (const c of line.matchAll(CODE_RE)) {
      const code = (c[1] + c[2]).toUpperCase();
      const engine = ecu ? ENGINE_RE.test(ecu) : code[0] === "P";
      const key = (engine ? "ENG" : ecu || defaultEcu(code[0])) + code;
      if (seen.has(key)) continue;
      seen.add(key);
      if (engine) (pending ? out.pending : out.stored).push(code);
      else out.modules.push({ ecu: ecu || defaultEcu(code[0]), code, confirmed: !pending });
    }
  }
  return out;
}

/** Turn typed values into a few synthetic samples the engine understands. */
export function buildManualScan(i: ManualInput): ScanData {
  const v = i.values;
  const codes = parseManualCodes(i.codesText);
  const samples: Sample[] = [];
  const idleRpm = v.idleRpm ?? 800;
  const hasIdle = [v.trimIdle, v.coolantMax, v.voltsRunning, v.idleRpm, v.railCmd].some((x) => x !== undefined);
  const hasHigh = [v.trimHigh, v.boostCmd].some((x) => x !== undefined);
  const base = (rpm: number): LiveValues => ({ rpm, speed: 0, throttle: rpm > 1500 ? 30 : 4 });
  if (hasIdle) {
    for (let k = 0; k < 5; k++) {
      const s: LiveValues = { ...base(idleRpm + (k % 2 ? 10 : -10)) };
      if (v.trimIdle !== undefined) Object.assign(s, { stft1: 0, ltft1: v.trimIdle });
      if (v.coolantMax !== undefined) s.coolant = v.coolantMax;
      if (v.voltsRunning !== undefined) s.moduleVoltage = v.voltsRunning;
      if (v.railCmd !== undefined && v.railAct !== undefined) Object.assign(s, { railCmd: v.railCmd, railAct: v.railAct });
      samples.push({ t: k * 1000, phase: "idle", v: s });
    }
  }
  if (hasHigh) {
    for (let k = 0; k < 5; k++) {
      const s: LiveValues = { ...base(2500) };
      if (v.trimHigh !== undefined) Object.assign(s, { stft1: 0, ltft1: v.trimHigh });
      if (v.coolantMax !== undefined) s.coolant = v.coolantMax;
      if (v.boostCmd !== undefined && v.boostAct !== undefined) Object.assign(s, { boostCmd: v.boostCmd, boostAct: v.boostAct });
      if (v.railCmd !== undefined && v.railAct !== undefined) Object.assign(s, { railCmd: v.railCmd * 1.6, railAct: v.railAct * 1.6 });
      samples.push({ t: 6000 + k * 1000, phase: "high", v: s });
    }
  }
  const battery =
    v.voltsOff !== undefined ? { volts: v.voltsOff, engineRunning: false } : v.voltsRunning !== undefined ? { volts: v.voltsRunning, engineRunning: true } : null;
  return {
    date: new Date().toISOString(),
    vehicle: { vin: i.vin?.trim().toUpperCase() || null, label: i.label || undefined, displacementL: i.displacementL, fuel: i.fuel, odometerKm: i.odometerKm },
    adapter: "إدخال يدوي",
    protocol: "manual",
    dtcs: { stored: codes.stored, pending: codes.pending, permanent: [] },
    freeze: null,
    monitors: null,
    battery,
    samples,
    symptoms: i.symptoms,
    moduleDtcs: codes.modules,
  };
}

/** Analyse a manual entry, save it as a report and as a workshop case. */
export function manualReport(i: ManualInput): SavedReport {
  const scan = buildManualScan(i);
  const brand = brandFromVin(scan.vehicle.vin);
  const allCodes = [...scan.dtcs.stored, ...scan.dtcs.pending, ...(scan.moduleDtcs ?? []).map((m) => m.code)];
  const result = analyze(scan, workshop.statsFor(allCodes, brand.brand));
  result.findings.unshift({
    status: "info",
    title: "تحليل من إدخال يدوي",
    detail: "الأكواد والقيم أُدخلت يدويًا من جهاز آخر. للحصول على الكيلومتراج الحقيقي وحالة المصنع وصور التجميد، اربط القارئ.",
  });
  const rep: SavedReport = { id: scan.date, scan, result };
  workshop.saveCase({
    id: rep.id,
    date: scan.date,
    vin: scan.vehicle.vin ?? null,
    brand: brand.brand,
    make: brand.make,
    label: scan.vehicle.label,
    fuel: scan.vehicle.fuel,
    codes: allCodes,
    symptoms: scan.symptoms,
    suggested: result.causes.slice(0, 3).map((c) => c.id),
  });
  saveReport(rep);
  return rep;
}
