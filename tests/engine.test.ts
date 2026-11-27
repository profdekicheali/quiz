import { describe, expect, it } from "vitest";
import { analyze, o2Crossings } from "../src/analysis/engine";
import { SCENARIOS } from "../src/obd/simulator";
import { synthScan } from "./helpers";

const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;
const top = (id: string, o = {}) => analyze(synthScan(sc(id), o));

describe("root cause analysis", () => {
  it("vacuum leak: trims improve with rpm → vacuum leak ranked over MAF", () => {
    const r = top("vacuum_leak");
    expect(r.causes[0].id).toBe("vacuum_leak");
    const maf = r.causes.find((c) => c.id === "maf_dirty");
    expect(!maf || maf.probability < r.causes[0].probability / 2).toBe(true);
    expect(r.chains.some((c) => c.secondary.includes("P0300"))).toBe(true);
  });
  it("dirty MAF: lean at all rpm + low VE → MAF first", () => {
    const r = top("dirty_maf");
    expect(r.causes[0].id).toBe("maf_dirty");
  });
  it("single cylinder misfire under load → coil, and P0420 marked secondary", () => {
    const r = top("coil_cyl3");
    expect(r.causes[0].id).toBe("ignition_coil");
    expect(r.chains.some((c) => c.secondary.includes("P0420"))).toBe(true);
    expect(r.verdict.level).toBe("caution");
  });
  it("bad catalyst: downstream mirrors upstream", () => {
    const r = top("bad_cat");
    expect(r.causes[0].id).toBe("catalyst");
    expect(r.findings.some((f) => f.title.includes("المحفز") && f.status === "bad")).toBe(true);
  });
  it("thermostat stuck open", () => {
    expect(top("thermostat").causes[0].id).toBe("thermostat");
  });
  it("U-codes explained by charging failure", () => {
    const r = top("charging");
    expect(r.causes[0].id).toBe("alternator");
    expect(r.chains.some((c) => c.secondary.some((x) => x.startsWith("U")))).toBe(true);
  });
  it("healthy car scores high and is safe", () => {
    const r = top("healthy");
    expect(r.verdict.level).toBe("safe");
    expect(r.healthScore).toBeGreaterThanOrEqual(90);
    expect(r.causes.length).toBe(0);
  });
  it("symptoms shift the ranking", () => {
    const base = analyze({ ...synthScan(sc("healthy")), symptoms: ["hissing", "rough_idle"] });
    expect(base.causes[0].id).toBe("vacuum_leak");
  });
  it("counts O2 crossings with hysteresis", () => {
    expect(o2Crossings([0.1, 0.8, 0.1, 0.8, 0.5, 0.45, 0.1])).toBe(4);
  });
});
