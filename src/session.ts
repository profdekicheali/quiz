/**
 * Workshop session: one connected car. Runs the complete diagnosis (all modules + engine + live data),
 * combines every analysis, and records the result in the workshop memory.
 */
import type { Elm327 } from "./obd/elm327";
import type { SimulatorTransport } from "./obd/simulator";
import { runFullScan, type FullScan } from "./analysis/fullScan";
import { runScan } from "./analysis/scanner";
import { analyze } from "./analysis/engine";
import { analyzeMileage } from "./analysis/mileage";
import { analyzeFactory } from "./analysis/factory";
import type { Phase, ScanData } from "./analysis/types";
import { workshop } from "./workshop";
import { saveReport, type SavedReport } from "./storage";

export interface DiagnoseOptions {
  modules: "quick" | "full";
  deep: boolean;
  symptoms: string[];
  vehicle: ScanData["vehicle"];
  onProgress: (pct: number, label: string) => void;
  onPhase?: (phase: Phase) => Promise<void>;
  cancelled?: () => boolean;
  sim?: SimulatorTransport | null;
  durations?: { idle: number; high: number; o2: number };
}

export async function diagnose(elm: Elm327, o: DiagnoseOptions): Promise<SavedReport> {
  const full: FullScan = await runFullScan(elm, {
    mode: o.modules,
    learned: workshop.learned(),
    cancelled: o.cancelled,
    onProgress: (p, l) => o.onProgress(Math.round(p * 0.45), l),
  });
  const scan = await runScan(elm, {
    deep: o.deep,
    idleSeconds: o.durations?.idle ?? (o.sim ? 8 : 20),
    highSeconds: o.durations?.high ?? (o.sim ? 8 : 20),
    o2Seconds: o.durations?.o2 ?? (o.sim ? 6 : 8),
    vehicle: { ...o.vehicle, label: o.vehicle.label },
    symptoms: o.symptoms,
    signal: { get cancelled() { return !!o.cancelled?.(); } },
    onProgress: (p, l) => o.onProgress(45 + Math.round(p * 0.55), l),
    onPhase: async (phase) => {
      if (o.sim) o.sim.phase = phase;
      else await o.onPhase?.(phase);
    },
  });
  return finish(full, scan);
}

/** Combine a full module scan and an engine scan into one report and record it. */
export function finish(full: FullScan, scan: ScanData): SavedReport {
  const obdCodes = new Set([...scan.dtcs.stored, ...scan.dtcs.pending, ...scan.dtcs.permanent]);
  scan.moduleDtcs = full.ecus.flatMap((e) =>
    e.dtcs
      .filter((d) => !(e.short === "ECM" && obdCodes.has(d.code)))
      .map((d) => ({ ecu: e.name, code: d.code, confirmed: d.confirmed })),
  );
  if (!scan.vehicle.vin && full.vin) scan.vehicle.vin = full.vin;
  const allCodes = [...obdCodes, ...scan.moduleDtcs.map((m) => m.code)];
  const result = analyze(scan, workshop.statsFor(allCodes, full.brand));
  const mileage = analyzeMileage(full, workshop.history(full.vin));
  const factory = analyzeFactory(full, scan.samples, scan.vehicle.fuel, workshop.fleet(full.vin));

  if (mileage.status === "rolled_back" || mileage.status === "suspicious") {
    result.summary = `${mileage.title}: المعروض ${mileage.displayedKm?.toLocaleString("ar") ?? "—"} كم، والحقيقي التقديري ${mileage.estimatedRealKm?.toLocaleString("ar") ?? "—"} كم.\n` + result.summary;
  }
  const badFactory = factory.filter((x) => x.status === "bad");
  if (badFactory.length) result.summary = `حالة المصنع: ${badFactory.map((x) => x.title).join("، ")}.\n` + result.summary;
  if (mileage.status === "rolled_back") {
    result.findings.unshift({ status: "bad", title: "الكيلومتراج: العداد مُرجَع غالبًا", detail: `المعروض ${mileage.displayedKm?.toLocaleString("ar") ?? "—"} كم، والمسجّل في العقول حتى ${mileage.estimatedRealKm?.toLocaleString("ar")} كم.` });
  }
  for (const f of factory.filter((x) => x.status === "bad")) result.findings.unshift({ status: "bad", title: "حالة المصنع: " + f.title, detail: f.detail });

  const rep: SavedReport = { id: scan.date, scan, result, full, mileage, factory };
  workshop.recordVisit(full, mileage.displayedKm ?? mileage.estimatedRealKm, scan.vehicle.label);
  workshop.saveCase({
    id: rep.id,
    date: scan.date,
    vin: full.vin,
    brand: full.brand,
    make: full.make,
    label: scan.vehicle.label,
    fuel: scan.vehicle.fuel,
    codes: allCodes,
    symptoms: scan.symptoms,
    suggested: result.causes.slice(0, 3).map((c) => c.id),
  });
  saveReport(rep);
  return rep;
}
