import { useEffect, useMemo, useRef, useState } from "react";
import { Elm327 } from "./obd/elm327";
import { bluetoothSupported, connectBluetooth, connectSerial, serialSupported } from "./obd/transport";
import { SCENARIOS, SimulatorTransport } from "./obd/simulator";
import type { Phase, ScanData } from "./analysis/types";
import { SYMPTOMS } from "./kb/symptoms";
import { Report } from "./ui/Report";
import { LiveView } from "./ui/LiveView";
import { AgentChat } from "./ui/AgentChat";
import { WorkshopView } from "./ui/WorkshopView";
import { DialogView, type Dialog } from "./ui/Modals";
import { createHost } from "./agent/host";
import { diagnose } from "./session";
import { getPref, loadReports, deleteReport, setPref, type SavedReport } from "./storage";

type Tab = "scan" | "agent" | "report" | "live" | "workshop" | "settings";

export default function App() {
  const [elm, setElm] = useState<Elm327 | null>(null);
  const [sim, setSim] = useState<SimulatorTransport | null>(null);
  const [status, setStatus] = useState("غير متصل");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("scan");
  const [scenario, setScenario] = useState(SCENARIOS[0].id);
  const [progress, setProgress] = useState<{ pct: number; label: string } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [displacement, setDisplacement] = useState(getPref("disp", "2.0"));
  const [fuel, setFuel] = useState<"gasoline" | "diesel">((getPref("fuel", "gasoline") as "gasoline" | "diesel") || "gasoline");
  const [label, setLabel] = useState(getPref("label", ""));
  const [fullModules, setFullModules] = useState(false);
  const [deep, setDeep] = useState(true);
  const [report, setReport] = useState<SavedReport | null>(null);
  const [history, setHistory] = useState<SavedReport[]>(() => loadReports());
  const [apiKey, setApiKey] = useState(getPref("apiKey"));
  const cancel = useRef(false);

  useEffect(() => setPref("disp", displacement), [displacement]);
  useEffect(() => setPref("fuel", fuel), [fuel]);
  useEffect(() => setPref("label", label), [label]);
  useEffect(() => setPref("apiKey", apiKey), [apiKey]);

  // live references for the agent host (it outlives renders)
  const live = useRef({ elm, sim, report, symptoms, vehicle: {} as ScanData["vehicle"] });
  live.current = { elm, sim, report, symptoms, vehicle: { displacementL: parseFloat(displacement) || 2.0, fuel, label: label || undefined } };

  const ask = <T,>(make: (resolve: (v: T) => void) => Dialog) => new Promise<T>((resolve) => setDialog(make(resolve)));
  const instructFor = (phase: Phase) =>
    phase === "high"
      ? ask<void>((resolve) => ({ kind: "instruct", text: "والسيارة على P أو N وفرامل اليد مشدودة: ثبّت المحرك على حوالي 2500 دورة، واستمر حتى ينتهي التسجيل (حوالي 30 ثانية).", resolve }))
      : Promise.resolve();

  const host = useMemo(
    () =>
      createHost({
        elm: () => live.current.elm,
        sim: () => live.current.sim,
        report: () => live.current.report,
        setReport: (r) => {
          setReport(r);
          setHistory(loadReports());
        },
        vehicle: () => live.current.vehicle,
        symptoms: () => live.current.symptoms,
        ask: (spec) => ask<string>((resolve) => ({ kind: "ask", spec, resolve })),
        confirm: (title, detail) => ask<boolean>((resolve) => ({ kind: "confirm", title, detail, resolve })),
        instruct: (text) => ask<void>((resolve) => ({ kind: "instruct", text, resolve })),
        progress: (pct, l) => setProgress(pct >= 100 ? null : { pct, label: l }),
      }),
    [],
  );

  async function connect(kind: "ble" | "serial" | "sim") {
    setError("");
    setBusy(true);
    try {
      if (elm) await elm.close();
      let transport;
      let s: SimulatorTransport | null = null;
      if (kind === "ble") transport = await connectBluetooth();
      else if (kind === "serial") transport = await connectSerial();
      else {
        const sc = SCENARIOS.find((x) => x.id === scenario)!;
        s = new SimulatorTransport(sc, Date.now() % 1000);
        transport = s;
        setFuel(sc.fuel ?? "gasoline");
        setDisplacement(String(sc.displacementL ?? 2.0));
        setLabel("");
      }
      setStatus("جارٍ تهيئة القارئ والبحث عن بروتوكول السيارة…");
      const e = new Elm327(transport);
      const info = await e.init();
      setElm(e);
      setSim(s);
      setReport(null);
      const chip = info.chip ? `شريحة ${info.chip}` : kind === "sim" ? "" : `${info.elm || "ELM327"} (ليست STN: قد لا تُقرأ كل العقول)`;
      setStatus(`متصل: ${transport.name} — ${info.protocol.replace(/^AUTO,\s*/, "")}${chip ? " — " + chip : ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("غير متصل");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    await elm?.close();
    setElm(null);
    setSim(null);
    setStatus("غير متصل");
  }

  async function runDiagnosis() {
    if (!elm) return;
    setBusy(true);
    setError("");
    cancel.current = false;
    try {
      const rep = await diagnose(elm, {
        modules: fullModules ? "full" : "quick",
        deep,
        symptoms,
        vehicle: live.current.vehicle,
        sim,
        cancelled: () => cancel.current,
        onProgress: (pct, l) => setProgress({ pct, label: l }),
        onPhase: instructFor,
      });
      setReport(rep);
      setHistory(loadReports());
      setTab("report");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function clearCodes() {
    if (!elm) return;
    if (!confirm("سيتم مسح أكواد كمبيوتر المحرك ولقطة التجميد. لا تمسح قبل إصلاح السبب. متابعة؟")) return;
    const ok = await elm.clearDtcs();
    alert(ok ? "تم مسح الأكواد. أعد الفحص بعد دورة قيادة." : "لم يؤكد الكمبيوتر المسح (أطفئ المحرك واترك المفتاح على ON).");
  }

  const toggleSymptom = (id: string) => setSymptoms((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const TABS: [Tab, string][] = [
    ["scan", "الفحص"],
    ["agent", "المهندس الذكي"],
    ["report", "التقرير"],
    ["live", "القيم الحية"],
    ["workshop", "الورشة"],
    ["settings", "الإعدادات"],
  ];

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img src="./icon.svg" alt="" width={34} height={34} />
          <div>
            <h1>المهندس — تشخيص ذكي</h1>
            <small>لا يقرأ الأكواد فقط… بل يجد العطل</small>
          </div>
        </div>
        <div className={"conn " + (elm ? "on" : "off")}>{status}</div>
      </header>

      <nav className="tabs">
        {TABS.map(([k, n]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)} disabled={k === "report" && !report}>
            {n}
          </button>
        ))}
      </nav>

      {error && <div className="alert bad">{error}</div>}
      {progress && tab !== "scan" && (
        <div className="progress slim">
          <div style={{ width: progress.pct + "%" }} />
          <span>
            {progress.label} — {progress.pct}%
          </span>
        </div>
      )}

      {tab === "scan" && (
        <main className="grid">
          <section className="card">
            <h2>1. الاتصال بالسيارة</h2>
            {!elm ? (
              <>
                <div className="row wrap">
                  <button className="primary" onClick={() => connect("ble")} disabled={busy || !bluetoothSupported()}>
                    بلوتوث BLE
                  </button>
                  <button onClick={() => connect("serial")} disabled={busy || !serialSupported()}>
                    USB / Serial
                  </button>
                </div>
                {!bluetoothSupported() && <p className="muted">البلوتوث يتطلب Chrome على أندرويد أو الحاسوب، عبر HTTPS.</p>}
                <hr />
                <label>
                  أو جرّب المحاكي بسيارة افتراضية:
                  <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
                    {SCENARIOS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted">{SCENARIOS.find((s) => s.id === scenario)?.description}</p>
                <button onClick={() => connect("sim")} disabled={busy}>
                  تشغيل المحاكي
                </button>
              </>
            ) : (
              <div className="row wrap">
                <button onClick={disconnect} disabled={busy}>
                  قطع الاتصال
                </button>
                <button className="danger" onClick={clearCodes} disabled={busy}>
                  مسح أكواد المحرك
                </button>
              </div>
            )}
          </section>

          <section className="card">
            <h2>2. السيارة</h2>
            <div className="row wrap">
              <label>
                الاسم/الطراز
                <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="مثال: Golf 7 2.0 TDI" />
              </label>
              <label>
                الوقود
                <select value={fuel} onChange={(e) => setFuel(e.target.value as "gasoline" | "diesel")}>
                  <option value="gasoline">بنزين (essence)</option>
                  <option value="diesel">ديزل (gasoil)</option>
                </select>
              </label>
              <label>
                السعة (لتر)
                <input type="number" step="0.1" min="0.8" max="8" value={displacement} onChange={(e) => setDisplacement(e.target.value)} />
              </label>
            </div>
            <p className="muted">الماركة والسنة تُعرف تلقائيًا من رقم الهيكل.</p>
          </section>

          <section className="card wide">
            <h2>3. ماذا يشتكي الزبون؟ (اختياري — يرفع الدقة)</h2>
            <div className="chips">
              {SYMPTOMS.map((s) => (
                <button key={s.id} className={"chip " + (symptoms.includes(s.id) ? "sel" : "")} onClick={() => toggleSymptom(s.id)}>
                  {s.name}
                </button>
              ))}
            </div>
          </section>

          <section className="card wide">
            <h2>4. التشخيص</h2>
            <div className="row wrap">
              <button className="primary big" disabled={!elm || busy} onClick={runDiagnosis}>
                تشخيص شامل: كل العقول + المحرك
              </button>
              <button className="primary big alt" disabled={!elm || busy} onClick={() => setTab("agent")}>
                اسأل المهندس الذكي
              </button>
              {busy && progress && <button onClick={() => (cancel.current = true)}>إيقاف</button>}
            </div>
            <div className="row wrap opts">
              <label className="check">
                <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> اختبار 2500 دورة (يميّز بين الأسباب المتشابهة)
              </label>
              <label className="check">
                <input type="checkbox" checked={fullModules} onChange={(e) => setFullModules(e.target.checked)} /> بحث كامل عن كل العناوين (أبطأ، يجد عقولًا غير معروفة)
              </label>
            </div>
            {progress && (
              <div className="progress">
                <div style={{ width: progress.pct + "%" }} />
                <span>
                  {progress.label} — {progress.pct}%
                </span>
              </div>
            )}
          </section>
        </main>
      )}

      {tab === "agent" && <AgentChat apiKey={apiKey} host={host} connected={!!elm} />}
      {tab === "report" && report && <Report key={report.id} report={report} />}
      {tab === "live" && <LiveView elm={elm} sim={sim} />}
      {tab === "workshop" && (
        <WorkshopView
          elm={elm}
          report={report}
          history={history}
          onOpen={(h) => {
            setReport(h);
            setTab("report");
          }}
          onDelete={(id) => {
            deleteReport(id);
            setHistory(loadReports());
          }}
        />
      )}

      {tab === "settings" && (
        <main className="card">
          <h2>الإعدادات</h2>
          <label>
            مفتاح Claude API (لتشغيل المهندس الذكي)
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value.trim())} placeholder="sk-ant-..." dir="ltr" />
          </label>
          <p className="muted">
            يُحفظ المفتاح في هذا الجهاز فقط. عند استعمال المهندس الذكي تُرسَل بيانات الفحص (ومنها رقم الهيكل) إلى Anthropic. التحليل المحلي والمسح الشامل والكيلومتراج يعمل كله دون إنترنت.
          </p>
          {elm && (
            <>
              <h3>سجل أوامر الجهاز</h3>
              <pre className="log" dir="ltr">
                {elm.log.slice(-80).join("\n")}
              </pre>
            </>
          )}
        </main>
      )}

      {dialog && <DialogView d={dialog} close={() => setDialog(null)} />}
    </div>
  );
}
