import type { AnalysisResult, ScanData } from "./analysis/types";
import type { FullScan } from "./analysis/fullScan";
import type { MileageVerdict } from "./analysis/mileage";
import type { FactoryFinding } from "./analysis/factory";
import type { Diagnosis } from "./agent/agent";
import type { CoolSample, CoolingResult } from "./analysis/coolingTest";
import type { RoadResult } from "./analysis/roadTest";

/** Customer and registration data (typed or read from the carte grise). */
export interface ClientInfo {
  owner?: string;
  phone?: string;
  plate?: string;
  cgVin?: string;
  make?: string;
  model?: string;
  firstReg?: string;
  fuel?: string;
}

export interface SavedReport {
  id: string;
  scan: ScanData;
  result: AnalysisResult;
  full?: FullScan;
  mileage?: MileageVerdict;
  factory?: FactoryFinding[];
  ai?: string;
  agentDiagnosis?: Diagnosis;
  client?: ClientInfo;
  cooling?: { coldStart: boolean; samples: CoolSample[]; result: CoolingResult };
  road?: { result: RoadResult; trace: { t: number; speed: number; rpm: number }[] };
  purchase?: {
    checklist: Record<string, "good" | "fair" | "bad" | "unknown">;
    notes?: string;
    buyer?: string;
    body?: Record<string, "original" | "repainted" | "putty" | "replaced" | "dent" | "scratch">;
    consumption?: { oilPer1000?: number; coolant?: "none" | "some" | "often"; fuelL100?: number; measured?: { l100: number; km: number; liters: number; seconds: number } };
  };
}

const KEY = "obd.reports.v1";

export function loadReports(): SavedReport[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function saveReport(r: SavedReport) {
  try {
    const all = [r, ...loadReports().filter((x) => x.id !== r.id)].slice(0, 30);
    // keep storage small: drop raw samples from older reports
    all.forEach((x, i) => i > 4 && (x.scan = { ...x.scan, samples: [] }));
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

export function deleteReport(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(loadReports().filter((x) => x.id !== id)));
  } catch {
    /* ignore */
  }
}

export function getPref(k: string, d = ""): string {
  try {
    return localStorage.getItem("obd.pref." + k) ?? d;
  } catch {
    return d;
  }
}
export function setPref(k: string, v: string) {
  try {
    localStorage.setItem("obd.pref." + k, v);
  } catch {
    /* ignore */
  }
}

export function getClientDraft(): ClientInfo {
  try {
    return JSON.parse(getPref("clientDraft", "{}"));
  } catch {
    return {};
  }
}
export function setClientDraft(c: ClientInfo) {
  setPref("clientDraft", JSON.stringify(c));
}
