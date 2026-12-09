import { describe, expect, it } from "vitest";
import { Elm327 } from "../src/obd/elm327";
import { SCENARIOS, SimulatorTransport } from "../src/obd/simulator";
import { parseCanFrames, parseUdsDtcs } from "../src/obd/uds";
import { discoverMileageDids, runFullScan } from "../src/analysis/fullScan";
import { analyzeMileage } from "../src/analysis/mileage";
import { analyzeFactory } from "../src/analysis/factory";
import { analyze } from "../src/analysis/engine";
import { brandFromVin, modelYear } from "../src/kb/brands";
import { synthScan } from "./helpers";

const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;
async function connect(id: string) {
  const sim = new SimulatorTransport(sc(id));
  sim.latencyMs = 0;
  const elm = new Elm327(sim);
  await elm.init();
  return { sim, elm };
}

describe("ISO-TP / UDS parsing", () => {
  it("reassembles multi-frame replies per CAN id", () => {
    const raw = "77E101462F190575657\r77E215A5A5A4155\r77E225A48573132\r77E2333343536AAAA\r";
    const [r] = parseCanFrames(raw, false);
    expect(r.id).toBe(0x77e);
    expect(String.fromCharCode(...r.data.slice(3))).toBe("WVWZZZAUZHW123456");
  });
  it("decodes UDS DTC records with status", () => {
    const [d] = parseUdsDtcs([0x01, 0x71, 0x00, 0x0b]);
    expect(d.code).toBe("P0171");
    expect(d.confirmed && d.active).toBe(true);
  });
  it("brand and model year from VIN", () => {
    expect(brandFromVin("VF15RBJ0D52345678").brand).toBe("renault");
    expect(brandFromVin("WVWZZZAUZHW123456").brand).toBe("vag");
    expect(modelYear("WVWZZZAUZHW123456")).toBe(2017);
  });
});

describe("full scan against the simulator", () => {
  it("finds all VAG modules, identity and mileage; detects rollback", async () => {
    const { elm } = await connect("golf_odo");
    const fs = await runFullScan(elm, { mode: "quick" });
    expect(fs.brand).toBe("vag");
    expect(fs.ecus.map((e) => e.short).sort()).toEqual(["ABS", "ECM", "GW", "IC", "SRS", "TCM"]);
    const ic = fs.ecus.find((e) => e.short === "IC")!;
    expect(ic.partNumber).toBe("5G1920741C");
    expect(ic.mileage[0].km).toBe(98450);
    const m = analyzeMileage(fs);
    expect(m.status).toBe("rolled_back");
    expect(m.estimatedRealKm).toBe(246910);
    // the adapter is back in plain OBD mode afterwards
    expect((await elm.readLive(["rpm"])).rpm).toBeGreaterThan(500);
  });

  it("full-range discovery finds modules missing from the brand table", async () => {
    const custom = { ...sc("healthy"), ecus: [{ short: "ECM", req: 0x7e0, res: 0x7e8 }, { short: "X", req: 0x6f1, res: 0x6f9, systemName: "PARK ASSIST" }] };
    const sim = new SimulatorTransport(custom);
    sim.latencyMs = 0;
    const elm = new Elm327(sim);
    await elm.init();
    const fs = await runFullScan(elm, { mode: "full" });
    const x = fs.ecus.find((e) => e.addr.req === 0x6f1);
    expect(x?.addr.res).toBe(0x6f9);
    expect(x?.name).toContain("PARK ASSIST");
  });

  it("detects a swapped ABS module and reads its codes", async () => {
    const { elm } = await connect("clio_abs_swap");
    const fs = await runFullScan(elm, { mode: "quick" });
    const abs = fs.ecus.find((e) => e.short === "ABS")!;
    expect(abs.dtcs[0].code).toBe("C0040");
    expect(abs.dtcs[0].ftbText).toBe("لا توجد إشارة");
    const f = analyzeFactory(fs, [], "diesel");
    expect(f.some((x) => x.status === "bad" && x.ecu === abs.name)).toBe(true);
  });

  it("mileage wizard learns an unknown odometer location", async () => {
    const { elm } = await connect("clio_abs_swap");
    const hits = await discoverMileageDids(elm, { req: 0x743, res: 0x763 }, 134200, [[0x2200, 0x22ff]]);
    expect(hits).toEqual([{ did: 0x2202, encoding: "u24", km: 134215 }]);
    const fs = await runFullScan(elm, { mode: "quick", learned: [{ brand: "renault", req: 0x743, did: 0x2202, encoding: "u24" }] });
    expect(fs.ecus.find((e) => e.short === "IC")!.mileage[0]).toMatchObject({ km: 134215, learned: true });
  });

  it("software unseen on identical modules is flagged", async () => {
    const { elm } = await connect("leon_delete");
    const fs = await runFullScan(elm, { mode: "quick" });
    const f = analyzeFactory(fs, synthScan(sc("leon_delete")).samples, "diesel", { swByPart: { "04L906021DT": { "5427": 4, "5430": 1 } } });
    const titles = f.map((x) => x.title).join(" | ");
    expect(titles).toContain("نسخة برنامج غير مألوفة");
    expect(titles).toContain("EGR معطّل");
    expect(titles).toContain("DPF ملغى");
  });

  it("history: mileage lower than a previous visit is a rollback", () => {
    const fs = { date: "", vin: "X", brand: "vag" as const, make: "", year: null, ecus: [], obd: { odometer: 120000, distSinceClear: null, distMil: null }, mode: "quick" as const, durationMs: 0 };
    expect(analyzeMileage(fs, [{ date: "2025-01-01", km: 150000 }]).status).toBe("rolled_back");
  });
});

describe("diesel analysis", () => {
  const diesel = (id: string) => analyze({ ...synthScan(sc(id)), vehicle: { displacementL: 1.6, fuel: "diesel" } });
  it("low rail pressure only under load → fuel filter / supply first", () => {
    const r = diesel("hdi_rail");
    expect(r.causes[0].id).toBe("diesel_filter");
    expect(r.causes.findIndex((c) => c.id === "injector_leakoff")).toBeGreaterThan(1);
  });
  it("low boost with healthy rail → boost leak first", () => {
    const r = diesel("crdi_boost");
    expect(r.causes[0].id).toBe("boost_leak");
    expect(r.causes.some((c) => c.id === "diesel_filter")).toBe(false);
  });
  it("module codes from a full scan join the analysis", () => {
    const r = analyze({ ...synthScan(sc("healthy")), moduleDtcs: [{ ecu: "ABS", code: "C0040", confirmed: true }] });
    expect(r.causes[0].id).toBe("wheel_speed");
    expect(r.dtcs[0].ecu).toBe("ABS");
  });
  it("workshop history raises confirmed causes", () => {
    const base = diesel("crdi_boost");
    const withHist = analyze({ ...synthScan(sc("crdi_boost")), vehicle: { displacementL: 2, fuel: "diesel" } }, [{ causeId: "vgt_stuck", matches: 5, total: 6 }]);
    expect(withHist.causes[0].id).toBe("vgt_stuck");
    expect(base.causes[0].id).not.toBe("vgt_stuck");
  });
});

describe("diesel sanity", () => {
  it("a healthy diesel has no invented MAF fault", () => {
    const r = analyze({ ...synthScan(sc("golf_odo")), vehicle: { displacementL: 2, fuel: "diesel" } });
    expect(r.causes.length).toBe(0);
    expect(r.verdict.level).toBe("safe");
  });
});

describe("per-module freeze frame", () => {
  it("reads and decodes a module snapshot, and uses its odometer for the mileage check", async () => {
    const { elm } = await connect("golf_odo");
    const fs = await runFullScan(elm, { mode: "quick" });
    const abs = fs.ecus.find((e) => e.short === "ABS")!;
    const snap = abs.dtcs[0].snapshot![0];
    expect(snap.values.find((v) => v.unit === "km/h")!.value).toBe(74);
    expect(snap.values.find((v) => v.odometer)!.value).toBe(231560);
    const m = analyzeMileage(fs);
    expect(m.readings.some((r) => r.kind === "snapshot" && r.km === 231560)).toBe(true);
    expect(m.reasons.join(" ")).toContain("لحظة ظهور العطل C0045");
  });
  it("snapshot parser keeps unknown DIDs as raw hex", async () => {
    const { parseSnapshots } = await import("../src/obd/uds");
    const s = parseSnapshots([0x01, 0x02, 0xf4, 0x0d, 0x50, 0x12, 0x34, 0xaa, 0xbb]);
    expect(s[0].values[0].value).toBe(0x50);
    expect(s[0].rawRest).toBe("12 34 aa bb");
  });
});
