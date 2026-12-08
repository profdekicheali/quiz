import { describe, expect, it } from "vitest";
import { decodeDtc, parseDtcResponse } from "../src/obd/dtc";
import { Elm327, parseHexFrames } from "../src/obd/elm327";
import { decodeMonitorStatus, decodeSupported } from "../src/obd/pids";
import { SCENARIOS, SimulatorTransport } from "../src/obd/simulator";

describe("DTC decoding", () => {
  it("decodes the four letters", () => {
    expect(decodeDtc(0x01, 0x71)).toBe("P0171");
    expect(decodeDtc(0x41, 0x23)).toBe("C0123");
    expect(decodeDtc(0x81, 0x00)).toBe("B0100");
    expect(decodeDtc(0xc1, 0x00)).toBe("U0100");
    expect(decodeDtc(0x2a, 0x00)).toBe("P2A00");
  });
  it("parses CAN frames with count byte", () => {
    expect(parseDtcResponse([0x43, 0x02, 0x01, 0x71, 0x03, 0x00], true)).toEqual(["P0171", "P0300"]);
  });
  it("parses legacy frames with padding", () => {
    expect(parseDtcResponse([0x43, 0x01, 0x71, 0x00, 0x00, 0x00, 0x00], false)).toEqual(["P0171"]);
  });
});

describe("ELM327 reply parsing", () => {
  it("handles single frames with echo noise", () => {
    expect(parseHexFrames("SEARCHING...\r410C0BB8\r\r")).toEqual([[0x41, 0x0c, 0x0b, 0xb8]]);
  });
  it("joins ISO-TP multi-frame replies", () => {
    const raw = "00A\r0:43040171017403\r1:00030100000000\r";
    const [f] = parseHexFrames(raw);
    expect(f.length).toBe(10);
    expect(parseDtcResponse(f, true)).toEqual(["P0171", "P0174", "P0300", "P0301"]);
  });
  it("decodes supported pid bitmaps and monitor status", () => {
    expect(decodeSupported(0, [0x80, 0, 0, 0x01])).toEqual([1, 32]);
    const m = decodeMonitorStatus([0x82, 0x07, 0x65, 0x01]);
    expect(m.milOn).toBe(true);
    expect(m.dtcCount).toBe(2);
    expect(m.monitors.find((x) => x.name.includes("Catalyst"))?.complete).toBe(false);
  });
});

describe("ELM327 against simulator", () => {
  it("reads VIN, codes, freeze frame and live data", async () => {
    const sc = SCENARIOS.find((s) => s.id === "vacuum_leak")!;
    const sim = new SimulatorTransport(sc);
    sim.latencyMs = 0;
    const elm = new Elm327(sim);
    const info = await elm.init();
    expect(info.protocol).toContain("15765");
    expect(elm.isCan).toBe(true);
    expect(await elm.readVin()).toBe(sc.vin);
    expect(await elm.readDtcs("03")).toEqual(["P0171", "P0174"]);
    expect(await elm.readDtcs("07")).toEqual(["P0300"]);
    const ff = await elm.readFreezeFrame();
    expect(ff.dtc).toBe("P0171");
    expect(ff.values.rpm).toBe(760);
    const live = await elm.readLive(["rpm", "coolant", "ltft1", "maf", "moduleVoltage"]);
    expect(live.rpm).toBeGreaterThan(600);
    expect(live.coolant).toBe(90);
    expect(live.ltft1).toBeGreaterThan(10);
    expect(await elm.readBatteryVoltage()).toBeGreaterThan(13);
    expect(await elm.clearDtcs()).toBe(true);
    expect(await elm.readDtcs("03")).toEqual([]);
  });
  it("reads many codes split across frames", async () => {
    const sc = { ...SCENARIOS[0], stored: ["P0171", "P0174", "P0300", "P0301", "P0420", "U0100"] };
    const sim = new SimulatorTransport(sc);
    sim.latencyMs = 0;
    const elm = new Elm327(sim);
    await elm.init();
    expect(await elm.readDtcs("03")).toEqual(sc.stored);
  });
});

describe("adapter chip detection", () => {
  it("recognises an STN chip", async () => {
    const sim = new SimulatorTransport(SCENARIOS[0]);
    sim.latencyMs = 0;
    const elm = new Elm327(sim);
    expect((await elm.init()).chip).toContain("STN");
  });
});
