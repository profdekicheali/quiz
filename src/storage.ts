import type { AnalysisResult, ScanData } from "./analysis/types";

export interface SavedReport {
  id: string;
  scan: ScanData;
  result: AnalysisResult;
  ai?: string;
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
