import type { LiveValues } from "../obd/elm327";
import type { MonitorStatus } from "../obd/pids";
import type { Severity } from "../kb/dtcs";
import type { System } from "../kb/causes";

export type Phase = "idle" | "high" | "o2" | "drive";

export interface Sample {
  t: number;
  phase: Phase;
  v: LiveValues;
}

export interface ScanData {
  date: string;
  vehicle: { vin?: string | null; label?: string; displacementL: number; fuel: "gasoline" | "diesel"; odometerKm?: number };
  adapter?: string;
  protocol?: string;
  dtcs: { stored: string[]; pending: string[]; permanent: string[] };
  freeze: { dtc: string | null; values: LiveValues } | null;
  monitors: MonitorStatus | null;
  /** adapter-measured voltage at scan start, and whether the engine was running then */
  battery: { volts: number | null; engineRunning: boolean } | null;
  samples: Sample[];
  symptoms: string[];
  /** codes read from the other modules during a full scan (ABS, airbag, cluster…) */
  moduleDtcs?: { ecu: string; code: string; confirmed: boolean }[];
}

/** case-based evidence from repairs confirmed in the workshop */
export interface WorkshopStat {
  causeId: string;
  matches: number;
  total: number;
}

export interface Evidence {
  text: string;
  /** likelihood ratio applied to the cause */
  lr: number;
  source: "dtc" | "live" | "freeze" | "symptom" | "pattern" | "workshop";
}

export interface RankedCause {
  id: string;
  name: string;
  system: System;
  probability: number;
  evidence: Evidence[];
  tests: string[];
  parts: string[];
  cost: [number, number];
  difficulty: string;
  diy: boolean;
}

export interface Finding {
  status: "ok" | "warn" | "bad" | "info";
  title: string;
  detail: string;
  early?: boolean;
}

export interface Chain {
  primary: string;
  secondary: string[];
  explanation: string;
}

export interface DtcView {
  code: string;
  ecu?: string;
  kind: "stored" | "pending" | "permanent";
  desc: string;
  severity: Severity;
  drive?: string;
}

export interface AnalysisResult {
  verdict: { level: "safe" | "caution" | "stop"; text: string };
  healthScore: number;
  systemScores: { system: System; name: string; score: number }[];
  dtcs: DtcView[];
  causes: RankedCause[];
  findings: Finding[];
  chains: Chain[];
  stats: Record<string, number | null>;
  summary: string;
}
