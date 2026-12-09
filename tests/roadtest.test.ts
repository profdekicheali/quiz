import { describe, expect, it } from "vitest";
import { Elm327 } from "../src/obd/elm327";
import { SCENARIOS, SimulatorTransport } from "../src/obd/simulator";
import { analyzeRoad, classify, type RoadSample } from "../src/analysis/roadTest";
import { ROAD_KEYS } from "../src/ui/roadKeys";

async function drive(id: string, marks: number[] = [], jitter = false) {
  const sc = SCENARIOS.find((s) => s.id === id)!;
  const sim = new SimulatorTransport(sc);
  sim.latencyMs = 0;
  const elm = new Elm327(sim);
  await elm.init();
  sim.startRoadTest(8);
  const samples: RoadSample[] = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t <= 470; t += jitter ? 0.7 + rnd() * 0.7 : 1) {
    sim.road!.t0 = Date.now() - (t * 1000) / 8;
    const v = await elm.readLive(ROAD_KEYS(sc.fuel ?? "gasoline"));
    samples.push({ t, v });
  }
  return { r: analyzeRoad(samples, { fuel: sc.fuel ?? "gasoline", displacementL: sc.displacementL ?? 2, manual: true, marks }), samples };
}
const lvl = (r: ReturnType<typeof analyzeRoad>, id: string) => r.sections.find((x) => x.id === id)?.level;

describe("full road test", () => {
  it("detects the driving states and covers every step", async () => {
    const { r, samples } = await drive("healthy");
    const st = classify(samples);
    expect(st.includes("accel") && st.includes("cruise") && st.includes("overrun") && st.includes("idle")).toBe(true);
    expect(r.coverage.accelEvents).toBe(2);
    expect(r.km).toBeGreaterThan(6);
  });
  it("healthy petrol car: everything ok", async () => {
    const { r } = await drive("healthy");
    for (const id of ["trims", "maf", "timing", "clutch", "charging"]) expect(lvl(r, id)).toBe("ok");
    expect(r.consumption).not.toBeNull();
  });
  it("dirty MAF: lean under load and low air at full throttle", async () => {
    const { r } = await drive("dirty_maf");
    expect(lvl(r, "trims")).toBe("bad");
    expect(lvl(r, "maf")).toBe("warn");
  });
  it("diesel low rail pressure under load", async () => {
    const { r } = await drive("hdi_rail");
    expect(lvl(r, "rail")).toBe("bad");
    expect(lvl(r, "boost")).toBe("ok");
  });
  it("diesel boost leak under load", async () => {
    const { r } = await drive("crdi_boost");
    expect(lvl(r, "boost")).toBe("bad");
    expect(lvl(r, "rail")).toBe("ok");
  });
  it("slipping clutch", async () => {
    const { r } = await drive("clutch_slip");
    expect(lvl(r, "clutch")).toBe("bad");
    const { r: ok } = await drive("golf_odo");
    expect(lvl(ok, "clutch")).toBe("ok");
  });
  it("slipping clutch is still found with irregular reading intervals, and a healthy diesel's consumption is normal", async () => {
    const { r } = await drive("clutch_slip", [], true);
    expect(lvl(r, "clutch")).toBe("bad");
    expect(lvl(r, "consumption")).toBe("ok");
  });
  it("a mark during a clutch slip says so", async () => {
    const { r } = await drive("clutch_slip", [122]);
    expect(r.marks[0].findings.join(" ")).toContain("انزلاق الكلتش");
  });
  it("a mark during the hard pull reports what was abnormal at that moment", async () => {
    const { r } = await drive("crdi_boost", [125]);
    expect(r.marks[0].findings.join(" ")).toContain("التيربو");
  });
});
