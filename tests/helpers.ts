import type { Scenario } from "../src/obd/simulator";
import type { Phase, Sample, ScanData } from "../src/analysis/types";

/** Build ScanData from a scenario on a virtual clock (10 Hz), no adapter involved. */
export function synthScan(sc: Scenario, opts: { deep?: boolean; symptoms?: string[] } = {}): ScanData {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const samples: Sample[] = [];
  let t = 0;
  const run = (phase: Phase, secs: number, hz: number) => {
    for (let i = 0; i < secs * hz; i++) {
      samples.push({ t, phase, v: sc.live(phase, t, rnd) });
      t += 1000 / hz;
    }
  };
  run("idle", 20, 1);
  if (opts.deep !== false) {
    run("high", 15, 1);
    run("o2", 8, 8);
  }
  return {
    date: new Date().toISOString(),
    vehicle: { vin: sc.vin, displacementL: 2.0, fuel: "gasoline" },
    dtcs: { stored: sc.stored, pending: sc.pending, permanent: sc.permanent },
    freeze: sc.freeze ? { dtc: sc.freeze.dtc, values: sc.freeze.values } : null,
    monitors: null,
    battery: { volts: sc.batteryOff, engineRunning: false },
    samples,
    symptoms: opts.symptoms ?? [],
  };
}
