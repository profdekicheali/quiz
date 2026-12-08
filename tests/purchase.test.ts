import { describe, expect, it } from "vitest";
import { Elm327 } from "../src/obd/elm327";
import { SCENARIOS, SimulatorTransport } from "../src/obd/simulator";
import { diagnose } from "../src/session";
import { analyzePurchase } from "../src/analysis/purchase";

async function report(id: string) {
  const sc = SCENARIOS.find((s) => s.id === id)!;
  const sim = new SimulatorTransport(sc);
  sim.latencyMs = 0;
  const elm = new Elm327(sim);
  await elm.init();
  return diagnose(elm, { modules: "quick", deep: true, symptoms: [], vehicle: { displacementL: sc.displacementL ?? 2, fuel: sc.fuel ?? "gasoline" }, sim, durations: { idle: 0.3, high: 0.3, o2: 0.3 }, onProgress: () => {} });
}

describe("buy / sell report", () => {
  it("rolled-back odometer → do not buy, real km used for engine life", async () => {
    const r = await report("golf_odo");
    const p = analyzePurchase(r, { checklist: {} });
    expect(p.mileageTrust.level).toBe("bad");
    expect(p.realKm).toBe(246910);
    expect(p.engineLife.baseKm).toBe(400000);
    expect(p.engineLife.remainingKm).toBe(400000 - 246910);
    expect(p.verdict.level).not.toBe("buy");
    expect(p.recommendation).toBeLessThan(75);
  }, 20000);

  it("a healthy car with a good visual check is recommended; bad checks pull it down", async () => {
    const r = await report("healthy");
    const good = analyzePurchase(r, { checklist: { body: "good", rust: "good", leaks: "good", noise: "good" } });
    expect(good.recommendation).toBeGreaterThan(80);
    const bad = analyzePurchase(r, { checklist: { body: "bad", rust: "bad", leaks: "bad", noise: "bad", smoke: "bad" } });
    expect(bad.recommendation).toBeLessThan(good.recommendation - 20);
    expect(bad.engineLife.expectedKm).toBeLessThan(good.engineLife.expectedKm);
  }, 20000);

  it("body damage lowers the recommendation and flags an accident", async () => {
    const r = await report("healthy");
    const clean = analyzePurchase(r, { checklist: {}, body: {} });
    const hit = analyzePurchase(r, { checklist: {}, body: { roof: "putty", door_fl: "replaced", hood: "repainted" } });
    expect(hit.recommendation).toBeLessThan(clean.recommendation - 15);
    expect(hit.negatives.some((n) => n.fr.includes("accident"))).toBe(true);
    expect(hit.scores.find((s) => s.id === "body")!.score).toBeLessThan(60);
  }, 20000);

  it("carte grise VIN different from the car's computer is a strong warning", async () => {
    const r = await report("healthy");
    const ok = analyzePurchase(r, { checklist: {}, cgVin: r.full!.vin! });
    const bad = analyzePurchase(r, { checklist: {}, cgVin: "VF1AAAAAA12345678" });
    expect(ok.positives.some((x) => x.fr.includes("VIN carte grise conforme"))).toBe(true);
    expect(bad.negatives[0].fr).toContain("VIN carte grise");
    expect(bad.recommendation).toBeLessThanOrEqual(ok.recommendation - 25);
  }, 20000);

  it("needed repairs give a negotiation total", async () => {
    const r = await report("hdi_rail");
    const p = analyzePurchase(r, { checklist: {} });
    expect(p.repairs.length).toBeGreaterThan(0);
    expect(p.repairTotal[1]).toBeGreaterThan(0);
  }, 20000);
});
