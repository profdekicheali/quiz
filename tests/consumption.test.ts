import { describe, expect, it } from "vitest";
import { ConsumptionMeter, fuelFlowLh } from "../src/analysis/consumption";
import { SCENARIOS } from "../src/obd/simulator";
import { lookupDtc } from "../src/kb/dtcs";
import { analyze } from "../src/analysis/engine";
import { synthScan } from "./helpers";

const drive = (id: string, secs: number) => {
  const sc = SCENARIOS.find((s) => s.id === id)!;
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const m = new ConsumptionMeter(sc.fuel ?? "gasoline");
  for (let t = 0; t <= secs * 1000; t += 500) m.add(t, sc.live("drive", t, rnd));
  return m;
};

describe("road-test consumption", () => {
  it("diesel with fuel-rate PID: about 4.6 L/h at 85 km/h ≈ 5.4 L/100 km", () => {
    const m = drive("hdi_rail", 600);
    expect(m.km).toBeGreaterThan(13);
    expect(m.averageL100!).toBeGreaterThan(5);
    expect(m.averageL100!).toBeLessThan(6);
  });
  it("petrol from MAF at stoichiometry", () => {
    const m = drive("healthy", 300);
    expect(m.supported).toBe(true);
    expect(m.averageL100!).toBeGreaterThan(6);
    expect(m.averageL100!).toBeLessThan(10);
  });
  it("diesel without fuel-rate PID is reported as unsupported", () => {
    expect(fuelFlowLh({ maf: 30, speed: 80 }, "diesel")).toBeNull();
    const m = new ConsumptionMeter("diesel");
    m.add(0, { maf: 30, speed: 80 });
    expect(m.supported).toBe(false);
  });
});

describe("oil codes", () => {
  it("oil level too low points at oil level, not VVT", () => {
    expect(lookupDtc("P250F").severity).toBe("high");
    const r = analyze({ ...synthScan(SCENARIOS.find((s) => s.id === "healthy")!), dtcs: { stored: ["P250F"], pending: [], permanent: [] } });
    expect(r.causes[0].id).toBe("oil_level_low");
  });
});
