import type { LiveKey } from "../obd/pids";

/** What the road test reads, by engine type (kept short so the adapter keeps up). */
export const ROAD_KEYS = (fuel: "gasoline" | "diesel"): LiveKey[] =>
  fuel === "diesel"
    ? ["speed", "rpm", "throttle", "load", "coolant", "moduleVoltage", "maf", "fuelRate", "railCmd", "railAct", "boostCmd", "boostAct", "egrError", "dpfDelta"]
    : ["speed", "rpm", "throttle", "load", "coolant", "moduleVoltage", "maf", "map", "stft1", "ltft1", "timing", "fuelRate"];
