/** Connects the AI agent's tools to the real adapter (or the simulator) and to the workshop UI. */
import type { AgentHost, Answer, AskSpec, Diagnosis } from "./agent";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { UdsClient, didAscii } from "../obd/uds";
import { PID_BY_KEY, PIDS, type LiveKey } from "../obd/pids";
import { CAUSES } from "../kb/causes";
import { workshop } from "../workshop";
import { diagnose } from "../session";
import { saveReport, type SavedReport } from "../storage";
import type { ScanData } from "../analysis/types";

export interface HostDeps {
  elm: () => Elm327 | null;
  sim: () => SimulatorTransport | null;
  report: () => SavedReport | null;
  setReport: (r: SavedReport) => void;
  vehicle: () => ScanData["vehicle"];
  symptoms: () => string[];
  ask: (spec: AskSpec) => Promise<Answer>;
  confirm: (title: string, detail: string) => Promise<boolean>;
  instruct: (text: string) => Promise<void>;
  progress: (pct: number, label: string) => void;
  durations?: { idle: number; high: number; o2: number };
}

const hex = (n: number) => "0x" + n.toString(16).toUpperCase();
const r2 = (n: number) => Math.round(n * 100) / 100;

function need(elm: Elm327 | null): Elm327 {
  if (!elm) throw new Error("الجهاز غير متصل بالسيارة.");
  return elm;
}

export function overviewOf(rep: SavedReport | null, vehicle: ScanData["vehicle"], symptoms: string[]) {
  if (!rep) return { status: "لا يوجد فحص بعد — شغّل full_scan", vehicle, symptoms };
  const { scan, result, full, mileage, factory } = rep;
  const series: Record<string, { idle?: string; high?: string }> = {};
  for (const phase of ["idle", "high"] as const) {
    const ss = scan.samples.filter((s) => s.phase === phase);
    const keys = new Set(ss.flatMap((s) => Object.keys(s.v)));
    for (const k of keys) {
      const v = ss.map((s) => s.v[k as LiveKey]).filter((x): x is number => x !== undefined);
      if (!v.length) continue;
      (series[k] ??= {})[phase] = `min ${r2(Math.min(...v))} / avg ${r2(v.reduce((a, b) => a + b, 0) / v.length)} / max ${r2(Math.max(...v))} ${PID_BY_KEY[k as LiveKey]?.unit ?? ""}`;
    }
  }
  return {
    vehicle: { ...scan.vehicle, vin: full?.vin ?? scan.vehicle.vin, make: full?.make, year: full?.year, brand: full?.brand },
    symptoms: scan.symptoms,
    modules: full?.ecus.map((e) => ({
      name: e.name,
      ecu_req: e.addr.req,
      address: `${hex(e.addr.req)}→${hex(e.addr.res)}`,
      partNumber: e.partNumber,
      software: e.swVersion,
      vinInModule: e.vin,
      dtcs: e.dtcs.map((d) => ({
        code: d.code,
        desc: d.desc,
        failureType: d.ftbText || undefined,
        confirmed: d.confirmed,
        active: d.active,
        freezeFrame: d.snapshot?.flatMap((sn) => sn.values.map((v) => `${v.fr}: ${v.value} ${v.unit}`)),
      })),
      mileageKm: e.mileage.map((m) => m.km),
    })),
    engineObdCodes: scan.dtcs,
    freezeFrame: scan.freeze,
    readinessMonitors: scan.monitors,
    batteryAtStart: scan.battery,
    liveDataSummary: series,
    localEngineRanking: result.causes.map((c) => ({ id: c.id, cause: c.name, probability: Math.round(c.probability * 100) + "%", evidence: c.evidence.slice(0, 4).map((e) => e.text) })),
    causalChains: result.chains,
    findings: result.findings.map((f) => `[${f.status}] ${f.title}: ${f.detail}`),
    mileage: mileage && { status: mileage.title, displayed: mileage.displayedKm, estimatedReal: mileage.estimatedRealKm, reasons: mileage.reasons },
    factory: factory?.map((f) => `[${f.status}] ${f.title}: ${f.detail}`),
    roadTest: rep.road?.result && { verdict: rep.road.result.verdict.ar, km: rep.road.result.km, sections: rep.road.result.sections.map((x) => `[${x.level}] ${x.ar}: ${x.detail}`), marks: rep.road.result.marks },
    coolingTest: rep.cooling?.result && { verdict: rep.cooling.result.verdict.ar, items: rep.cooling.result.items.map((x) => `[${x.level}] ${x.ar}: ${x.detail}`) },
  };
}

export function createHost(d: HostDeps): AgentHost {
  return {
    async overview() {
      return overviewOf(d.report(), d.vehicle(), d.symptoms());
    },

    async fullScan() {
      const elm = need(d.elm());
      const rep = await diagnose(elm, { modules: "quick", deep: false, symptoms: d.symptoms(), vehicle: d.vehicle(), sim: d.sim(), durations: d.durations, onProgress: d.progress });
      d.setReport(rep);
      d.progress(100, "");
      return overviewOf(rep, d.vehicle(), d.symptoms());
    },

    async readLive(keys, seconds, instruction) {
      const elm = need(d.elm());
      const valid = keys.filter((k): k is LiveKey => k in PID_BY_KEY);
      if (!valid.length) return { error: "لا توجد مفاتيح صالحة", available: PIDS.map((p) => p.key) };
      const sim = d.sim();
      if (instruction) {
        if (sim) sim.phase = /2500|3000|دور|rpm|تسارع|accél/i.test(instruction) ? "high" : "idle";
        else await d.instruct(instruction);
      }
      const series: Record<string, number[]> = {};
      const end = Date.now() + seconds * 1000;
      while (Date.now() < end) {
        const v = await elm.readLive(valid);
        for (const [k, x] of Object.entries(v)) (series[k] ??= []).push(x as number);
        d.progress(Math.round(100 - ((end - Date.now()) / (seconds * 1000)) * 100), "تسجيل قيم حية");
        if (sim) await new Promise((r) => setTimeout(r, 120));
      }
      if (sim) sim.phase = "idle";
      d.progress(100, "");
      const out: Record<string, unknown> = {};
      for (const k of valid) {
        const s = series[k];
        if (!s?.length) {
          out[k] = "غير مدعوم في هذه السيارة";
          continue;
        }
        const step = Math.max(1, Math.floor(s.length / 15));
        out[k] = { unit: PID_BY_KEY[k].unit, min: r2(Math.min(...s)), avg: r2(s.reduce((a, b) => a + b, 0) / s.length), max: r2(Math.max(...s)), samples: s.filter((_, i) => i % step === 0).map(r2) };
      }
      return { seconds, condition: instruction ?? "خمول", values: out };
    },

    async readModuleData(ecuReq, dids) {
      const elm = need(d.elm());
      const ecu = d.report()?.full?.ecus.find((e) => e.addr.req === ecuReq)?.addr ?? { req: ecuReq, res: ecuReq + 8 };
      const uds = new UdsClient(elm);
      const out: Record<string, unknown> = {};
      try {
        for (const did of dids) {
          const b = await uds.readDid(ecu, did);
          out[hex(did)] = b ? { hex: b.map((x) => x.toString(16).padStart(2, "0")).join(" "), ascii: didAscii(b) } : "لا رد / غير مدعوم";
        }
      } finally {
        await uds.exit();
      }
      return out;
    },

    ask: (spec) => d.ask(spec),
    confirm: (t, detail) => d.confirm(t, detail),

    async actuatorTest(ecuReq, did, control, description) {
      const elm = need(d.elm());
      const sim = d.sim();
      // Only tests confirmed for this exact car are allowed. On real cars none are confirmed yet.
      const allowed = sim?.ecus.find((e) => e.req === ecuReq)?.actuators?.includes(did);
      if (!allowed) return { unavailable: "هذا الاختبار غير مؤكد لهذه السيارة بعد. نفّذه بجهاز Launch/Autel واكتب لي النتيجة عبر سؤال." };
      const ecu = d.report()?.full?.ecus.find((e) => e.addr.req === ecuReq)?.addr ?? { req: ecuReq, res: ecuReq + 8 };
      const uds = new UdsClient(elm);
      try {
        const r = await uds.ioControl(ecu, did, control);
        return { test: description, accepted: !!r && r[0] === 0x6f, response: r?.map((x) => x.toString(16).padStart(2, "0")).join(" ") ?? null };
      } finally {
        await uds.exit();
      }
    },

    async clearCodes(ecuReq) {
      const elm = need(d.elm());
      const ecus = d.report()?.full?.ecus ?? [];
      const uds = new UdsClient(elm);
      const done: string[] = [];
      try {
        for (const e of ecus.filter((x) => ecuReq === null || x.addr.req === ecuReq)) if (await uds.clearDtcs(e.addr)) done.push(e.name);
      } finally {
        await uds.exit();
      }
      if (ecuReq === null || ecuReq === 0x7e0) await elm.clearDtcs();
      return { cleared: done };
    },

    workshopCases(codes) {
      const cs = workshop.similarCases(codes);
      if (!cs.length) return { note: "لا توجد حالات مؤكدة مشابهة في سجل الورشة بعد." };
      return cs.map((c) => ({ date: c.date.slice(0, 10), car: c.label || c.make, codes: c.codes, confirmedCause: CAUSES[c.confirmedCause!]?.name ?? c.confirmedCause, note: c.confirmedNote }));
    },

    causeCatalog() {
      return Object.values(CAUSES).map((c) => ({ id: c.id, name: c.name }));
    },

    saveDiagnosis(diag: Diagnosis) {
      const rep = d.report();
      if (!rep) return;
      const r = { ...rep, agentDiagnosis: diag };
      saveReport(r);
      d.setReport(r);
    },

    liveKeys() {
      const elm = d.elm();
      return PIDS.filter((p) => !elm || elm.isSupported(p.pid)).map((p) => ({ key: p.key, name: p.name, unit: p.unit }));
    },
  };
}
