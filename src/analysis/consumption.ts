/**
 * Road-test fuel consumption: integrates fuel flow (PID 5E, or MAF for petrol engines at stoichiometry)
 * and distance (vehicle speed) over time.
 */
import type { LiveValues } from "../obd/elm327";

const PETROL_AFR = 14.7;
const PETROL_DENSITY = 745; // g/L

/** Fuel flow in L/h from one live sample, or null if the car gives no usable value. */
export function fuelFlowLh(v: LiveValues, fuel: "gasoline" | "diesel"): number | null {
  if (v.fuelRate !== undefined) return v.fuelRate;
  if (fuel === "gasoline" && v.maf !== undefined) return (v.maf * 3600) / (PETROL_AFR * PETROL_DENSITY);
  return null; // diesel without PID 5E: air/fuel ratio varies, MAF alone cannot give fuel flow
}

export class ConsumptionMeter {
  liters = 0;
  km = 0;
  seconds = 0;
  instantL100: number | null = null;
  instantLh: number | null = null;
  supported: boolean | null = null;
  private last: number | null = null;

  constructor(private fuel: "gasoline" | "diesel") {}

  add(tMs: number, v: LiveValues) {
    const flow = fuelFlowLh(v, this.fuel);
    if (this.supported === null) this.supported = flow !== null;
    if (flow === null) return;
    const speed = v.speed ?? 0;
    this.instantLh = Math.round(flow * 100) / 100;
    this.instantL100 = speed > 5 ? Math.round(((flow / speed) * 100) * 10) / 10 : null;
    if (this.last !== null) {
      const dt = Math.min(5, (tMs - this.last) / 1000); // ignore gaps longer than 5 s
      this.liters += (flow * dt) / 3600;
      this.km += (speed * dt) / 3600;
      this.seconds += dt;
    }
    this.last = tMs;
  }

  get averageL100(): number | null {
    return this.km >= 0.2 ? Math.round((this.liters / this.km) * 1000) / 10 : null;
  }

  result() {
    return { l100: this.averageL100 ?? 0, km: Math.round(this.km * 10) / 10, liters: Math.round(this.liters * 100) / 100, seconds: Math.round(this.seconds) };
  }
}
