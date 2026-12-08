import { describe, expect, it } from "vitest";
import { Elm327 } from "../src/obd/elm327";
import { SCENARIOS, SimulatorTransport } from "../src/obd/simulator";
import { createHost } from "../src/agent/host";
import { DiagnosticAgent, TOOLS, executeTool, validate, type AskSpec } from "../src/agent/agent";
import type { SavedReport } from "../src/storage";

async function setup(id: string) {
  const sc = SCENARIOS.find((s) => s.id === id)!;
  const sim = new SimulatorTransport(sc);
  sim.latencyMs = 0;
  const elm = new Elm327(sim);
  await elm.init();
  let report: SavedReport | null = null;
  const asked: AskSpec[] = [];
  const host = createHost({
    elm: () => elm,
    sim: () => sim,
    report: () => report,
    setReport: (r) => (report = r),
    vehicle: () => ({ displacementL: sc.displacementL ?? 2, fuel: sc.fuel ?? "gasoline" }),
    symptoms: () => [],
    ask: async (s) => (asked.push(s), "11.2"),
    confirm: async () => true,
    instruct: async () => {},
    progress: () => {},
    durations: { idle: 0.3, high: 0.3, o2: 0.3 },
  });
  return { sim, elm, host, asked, get report() { return report; } };
}

describe("agent tools on the simulator", () => {
  it("full scan → overview with modules, mileage and ranking", async () => {
    const s = await setup("golf_odo");
    const ov = (await executeTool(s.host, "full_scan", {})) as { modules: { name: string }[]; mileage: { status: string } };
    expect(ov.modules.length).toBe(6);
    expect(ov.mileage.status).toContain("مُرجَع");
  });

  it("live data with a driving instruction switches the simulator to 2500 rpm", async () => {
    const s = await setup("hdi_rail");
    const r = (await executeTool(s.host, "read_live_data", { keys: ["rpm", "railCmd", "railAct", "nonsense"], seconds: 2, instruction: "ثبّت 2500 دورة" })) as { values: Record<string, { avg: number }> };
    expect(r.values.rpm.avg).toBeGreaterThan(2000);
    expect(r.values.railAct.avg).toBeLessThan(r.values.railCmd.avg * 0.85);
  }, 10000);

  it("reads raw module DIDs, runs a confirmed actuator test, refuses unknown ones", async () => {
    const s = await setup("hdi_rail");
    await executeTool(s.host, "full_scan", {});
    const raw = (await executeTool(s.host, "read_module_data", { ecu_req: 0x7e0, dids: [0xf187] })) as Record<string, { ascii: string }>;
    expect(raw["0xF187"].ascii).toBe("9677736680");
    const ok = (await executeTool(s.host, "actuator_test", { ecu_req: 0x7e0, did: 0x0301, control: [3, 1], description: "اختبار منظم الضغط" })) as { accepted: boolean };
    expect(ok.accepted).toBe(true);
    expect(s.sim.actuatorLog).toEqual(["ECM:301:0301"]);
    const no = (await executeTool(s.host, "actuator_test", { ecu_req: 0x7e0, did: 0x0999, control: [3], description: "x" })) as { unavailable?: string };
    expect(no.unavailable).toBeTruthy();
  });

  it("ask_mechanic returns the mechanic's answer", async () => {
    const s = await setup("healthy");
    const r = await executeTool(s.host, "ask_mechanic", { question: "جهد البطارية؟", answer_type: "number", unit: "V" });
    expect(r).toEqual({ answer: "11.2" });
    expect(s.asked[0].unit).toBe("V");
  });

  it("validates tool inputs", () => {
    expect(validate("read_live_data", { keys: "rpm", seconds: 3 })).not.toBeNull();
    expect(validate("clear_codes", { ecu_req: null })).toBeNull();
    expect(TOOLS.every((t) => "input_schema" in t)).toBe(true);
  });
});

describe("agent loop (mock model)", () => {
  it("runs tools, sends results back, and finishes", async () => {
    const s = await setup("healthy");
    const texts: string[] = [];
    const tools: string[] = [];
    const agent = new DiagnosticAgent("test", s.host, { onText: (t) => texts.push(t), onTool: (n, _i, st) => tools.push(n + ":" + st), onTurnEnd: () => {} });
    const replies = [
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "ask_mechanic", input: { question: "q", answer_type: "number" } }] },
      { stop_reason: "end_turn", content: [{ type: "text", text: "انتهى" }] },
    ];
    const sent: unknown[] = [];
    (agent as unknown as { client: unknown }).client = {
      beta: {
        messages: {
          stream: (params: { messages: unknown[] }) => {
            sent.push(structuredClone(params.messages));
            const r = replies.shift()!;
            let cb: ((d: string) => void) | null = null;
            return {
              on: (_e: string, f: (d: string) => void) => (cb = f),
              finalMessage: async () => {
                for (const b of r.content) if (b.type === "text") cb?.((b as { text: string }).text);
                return r;
              },
            };
          },
        },
      },
    };
    await agent.send("ابدأ");
    expect(tools).toEqual(["ask_mechanic:start", "ask_mechanic:done"]);
    expect(texts.at(-1)).toBe("انتهى");
    const second = sent[1] as { role: string; content: { type: string; content: string }[] }[];
    expect(second.at(-1)!.content[0].type).toBe("tool_result");
    expect(second.at(-1)!.content[0].content).toContain("11.2");
  });
});

describe("photo answers", () => {
  it("a photo from the mechanic reaches the model as an image block", async () => {
    const s = await setup("healthy");
    const host = { ...s.host, ask: async () => ({ text: "خرطوم", jpegBase64: "AAAA" }) };
    const r = (await executeTool(host, "ask_mechanic", { question: "صوّر الخرطوم", answer_type: "photo" })) as { __content: { type: string }[] };
    expect(r.__content.map((b) => b.type)).toEqual(["text", "image"]);
  });
});
