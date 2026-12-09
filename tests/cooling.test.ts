import { describe, expect, it } from "vitest";
import { Elm327 } from "../src/obd/elm327";
import { SCENARIOS, SimulatorTransport } from "../src/obd/simulator";
import { analyzeCooling, type CoolSample } from "../src/analysis/coolingTest";

/** Run a cold-start test on the simulator: `idleMin` minutes idling then `driveMin` minutes driving (engine time). */
async function coldTest(id: string, idleMin: number, driveMin = 0) {
  const sim = new SimulatorTransport(SCENARIOS.find((s) => s.id === id)!);
  sim.latencyMs = 0;
  const elm = new Elm327(sim);
  await elm.init();
  const accel = 20;
  sim.startColdTest(accel);
  const samples: CoolSample[] = [];
  const step = 3; // engine seconds per sample
  for (let t = 0; t <= (idleMin + driveMin) * 60; t += step) {
    sim.phase = t > idleMin * 60 ? "drive" : "idle";
    sim.thermal!.last = Date.now() - (step * 1000) / accel;
    const v = await elm.readLive(["coolant", "speed", "iat"]);
    samples.push({ t, temp: v.coolant!, speed: v.speed, iat: v.iat });
  }
  return analyzeCooling(samples, { coldStart: true });
}
const lvl = (r: Awaited<ReturnType<typeof coldTest>>, id: string) => r.items.find((x) => x.id === id)!.level;

describe("guided cooling test", () => {
  it("healthy car: thermostat opens near 88-92 °C, fan cycles, radiator ok", async () => {
    const r = await coldTest("healthy", 18);
    expect(r.thermostatOpenC).toBeGreaterThanOrEqual(85);
    expect(r.thermostatOpenC).toBeLessThanOrEqual(95);
    expect(r.fanCycles.length).toBeGreaterThanOrEqual(1);
    expect(lvl(r, "fan")).toBe("ok");
    expect(lvl(r, "radiator")).toBe("ok");
    expect(r.verdict.level).toBe("ok");
  });
  it("thermostat stuck open: never warms up", async () => {
    const r = await coldTest("thermostat", 15);
    expect(r.maxTemp).toBeLessThan(75);
    expect(lvl(r, "thermostat")).toBe("bad");
  });
  it("dead fan: overheats at idle", async () => {
    const r = await coldTest("fan_dead", 25);
    expect(r.maxTemp).toBeGreaterThanOrEqual(104);
    expect(lvl(r, "fan")).toBe("bad");
    expect(r.verdict.level).toBe("bad");
  });
  it("clogged radiator: slow fan recovery and hot while driving", async () => {
    const r = await coldTest("radiator_clogged", 18, 8);
    expect(["warn", "bad"]).toContain(lvl(r, "radiator"));
    expect(r.verdict.level).not.toBe("ok");
  });
  it("clogged radiator at idle only: hot flat plateau is recognised", async () => {
    const r = await coldTest("radiator_clogged", 22);
    expect(lvl(r, "radiator")).toBe("warn");
    expect(lvl(r, "fan")).not.toBe("bad");
  });
  it("erratic jumps are flagged", () => {
    const s: CoolSample[] = Array.from({ length: 60 }, (_, i) => ({ t: i * 2, temp: 85 + (i % 7 === 0 ? 9 : 0) }));
    const r = analyzeCooling(s, { coldStart: false });
    expect(r.items.find((x) => x.id === "air")!.level).toBe("warn");
  });
});
