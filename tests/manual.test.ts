import { describe, it, expect } from "vitest";
import { parseManualCodes, buildManualScan } from "../src/manual";
import { analyze } from "../src/analysis/engine";

describe("manual entry", () => {
  it("parses codes with modules and pending markers", () => {
    const p = parseManualCodes("P0171 P0174\nABS: C0040\nAirbag - B0001 en attente\nmoteur: p0300 pending\nU0121");
    expect(p.stored).toEqual(["P0171", "P0174"]);
    expect(p.pending).toEqual(["P0300"]);
    expect(p.modules).toEqual([
      { ecu: "ABS", code: "C0040", confirmed: true },
      { ecu: "Airbag", code: "B0001", confirmed: false },
      { ecu: "Réseau CAN", code: "U0121", confirmed: true },
    ]);
  });

  it("lean codes + idle-only lean trims point to a vacuum leak", () => {
    const scan = buildManualScan({ fuel: "gasoline", displacementL: 1.6, codesText: "P0171", values: { trimIdle: 24, trimHigh: 4 }, symptoms: [] });
    const r = analyze(scan, []);
    expect(r.causes[0].id).toBe("vacuum_leak");
  });

  it("diesel rail requested > actual gives a fuel-supply cause", () => {
    const scan = buildManualScan({ fuel: "diesel", displacementL: 1.6, codesText: "P0087", values: { railCmd: 350, railAct: 250 }, symptoms: [] });
    const r = analyze(scan, []);
    expect(r.causes.slice(0, 3).map((c) => c.system)).toContain("fuel");
  });
});
