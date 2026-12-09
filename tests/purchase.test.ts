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

  it("oil and coolant consumption are taken into account", async () => {
    const r = await report("healthy");
    const ok = analyzePurchase(r, { checklist: {}, consumption: { oilPer1000: 0.1, coolant: "none" } });
    const bad = analyzePurchase(r, { checklist: { oil: "bad" }, consumption: { oilPer1000: 0.8, coolant: "often" } });
    expect(ok.consumption.oil.level).toBe("ok");
    expect(bad.consumption.oil.level).toBe("bad");
    expect(bad.consumption.coolant.ar).toContain("جوان رأس");
    expect(bad.engineLife.expectedKm).toBeLessThan(ok.engineLife.expectedKm * 0.6);
    expect(bad.recommendation).toBeLessThan(ok.recommendation - 30);
  }, 20000);

  it("fuel consumption: idle measurement and owner's figure", async () => {
    const r = await report("hdi_rail");
    const p = analyzePurchase(r, { checklist: {}, consumption: { fuelL100: 9.5 } });
    expect(p.consumption.fuel.idleLh).toBeGreaterThan(0.5);
    expect(p.consumption.fuel.expected).toBeCloseTo(5.4, 1);
    expect(p.consumption.fuel.level).toBe("bad");
    const ok = analyzePurchase(r, { checklist: {}, consumption: { fuelL100: 5.5 } });
    expect(ok.consumption.fuel.level).toBe("ok");
  }, 20000);

  it("suspension section has its own score", async () => {
    const r = await report("healthy");
    const p = analyzePurchase(r, { checklist: { shocks: "bad", ball_joints: "bad", steering: "fair" } });
    expect(p.scores.find((s) => s.id === "suspension")!.score).toBeLessThan(70);
    expect(p.negatives.some((n) => n.fr.includes("Amortisseurs"))).toBe(true);
  }, 20000);

  it("a road-test measurement replaces the owner's figure", async () => {
    const r = await report("hdi_rail");
    const p = analyzePurchase(r, { checklist: {}, consumption: { fuelL100: 5, measured: { l100: 9.8, km: 6, liters: 0.59, seconds: 420 } } });
    expect(p.consumption.fuel.level).toBe("bad");
    expect(p.consumption.fuel.detail).toContain("تجربة الطريق");
  }, 20000);

  it("a failed cooling test lowers the recommendation", async () => {
    const r = await report("healthy");
    const { analyzeCooling } = await import("../src/analysis/coolingTest");
    const hot = analyzeCooling(Array.from({ length: 200 }, (_, i) => ({ t: i * 6, temp: Math.min(110, 25 + i * 0.6), speed: 0, iat: 24 })), { coldStart: true });
    const base = analyzePurchase(r, { checklist: {} });
    const withCool = analyzePurchase(r, { checklist: {}, cooling: hot });
    expect(hot.verdict.level).toBe("bad");
    expect(withCool.recommendation).toBeLessThan(base.recommendation - 8);
    expect(withCool.negatives.some((n) => n.fr.includes("Test refroidissement"))).toBe(true);
  }, 20000);

  it("a road test with a slipping clutch adds a repair and lowers the recommendation", async () => {
    const r = await report("healthy");
    const road = {
      durationS: 600, km: 9, maxSpeed: 105, coverage: { idleS: 120, cruiseS: 200, accelEvents: 2, overrunS: 20 }, marks: [], consumption: null,
      sections: [{ id: "clutch" as const, ar: "الكلتش (انزلاق)", fr: "Embrayage (patinage)", level: "bad" as const, detail: "" }],
      verdict: { level: "bad" as const, ar: "", fr: "" },
    };
    const base = analyzePurchase(r, { checklist: {} });
    const p = analyzePurchase(r, { checklist: {}, road });
    expect(p.repairs.some((x) => x.fr.includes("Embrayage"))).toBe(true);
    expect(p.recommendation).toBeLessThan(base.recommendation);
  }, 20000);

  it("needed repairs give a negotiation total", async () => {
    const r = await report("hdi_rail");
    const p = analyzePurchase(r, { checklist: {} });
    expect(p.repairs.length).toBeGreaterThan(0);
    expect(p.repairTotal[1]).toBeGreaterThan(0);
  }, 20000);
});
