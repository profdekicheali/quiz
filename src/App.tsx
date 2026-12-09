import { useEffect, useMemo, useRef, useState } from "react";
import { Elm327 } from "./obd/elm327";
import { bluetoothSupported, connectBluetooth, connectSerial, serialSupported } from "./obd/transport";
import { SCENARIOS, SimulatorTransport } from "./obd/simulator";
import type { Phase, ScanData } from "./analysis/types";
import { SYMPTOMS } from "./kb/symptoms";
import { SYMPTOM_FR } from "./i18n/fr";
import { Report } from "./ui/Report";
import { LiveView } from "./ui/LiveView";
import { AgentChat } from "./ui/AgentChat";
import { WorkshopView } from "./ui/WorkshopView";
import { PurchaseView } from "./ui/PurchaseView";
import { WorkshopSettings } from "./ui/WorkshopSettings";
import { DialogView, type Dialog } from "./ui/Modals";
import { Bi, Btn, Card, Ico } from "./ui/kit";
import { createHost } from "./agent/host";
import type { Answer } from "./agent/agent";
import { diagnose } from "./session";
import { ManualEntry } from "./ui/ManualEntry";
import { getPref, loadReports, deleteReport, setPref, type SavedReport } from "./storage";

type Tab = "scan" | "purchase" | "agent" | "report" | "live" | "workshop" | "settings";

const TABS: [Tab, string, string][] = [
  ["scan", "الفحص", "scan"],
  ["purchase", "بيع وشراء", "deal"],
  ["agent", "المهندس الذكي", "ai"],
  ["report", "التقرير", "report"],
  ["live", "القيم الحية", "live"],
  ["workshop", "الورشة", "workshop"],
  ["settings", "الإعدادات", "settings"],
];

export default function App() {
  const [elm, setElm] = useState<Elm327 | null>(null);
  const [sim, setSim] = useState<SimulatorTransport | null>(null);
  const [status, setStatus] = useState<{ ar: string; fr: string }>({ ar: "غير متصل", fr: "Non connecté" });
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
  const [theme, setTheme] = useState(getPref("theme", "auto"));
  const cancel = useRef(false);

  useEffect(() => setPref("disp", displacement), [displacement]);
  // print every collapsed section
  useEffect(() => {
    const open = () => document.querySelectorAll("details").forEach((d) => (d.open = true));
    window.addEventListener("beforeprint", open);
    return () => window.removeEventListener("beforeprint", open);
  }, []);
  useEffect(() => setPref("fuel", fuel), [fuel]);
  useEffect(() => setPref("label", label), [label]);
  useEffect(() => setPref("apiKey", apiKey), [apiKey]);
  useEffect(() => {
    setPref("theme", theme);
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const live = useRef({ elm, sim, report, symptoms, vehicle: {} as ScanData["vehicle"] });
  live.current = { elm, sim, report, symptoms, vehicle: { displacementL: parseFloat(displacement) || 2.0, fuel, label: label || undefined } };

  const ask = <T,>(make: (resolve: (v: T) => void) => Dialog) => new Promise<T>((resolve) => setDialog(make(resolve)));
  const instructFor = (phase: Phase) =>
    phase === "high"
      ? ask<void>((resolve) => ({ kind: "instruct", text: "والسيارة على P أو N وفرامل اليد مشدودة: ثبّت المحرك على حوالي 2500 دورة، واستمر حتى ينتهي التسجيل (حوالي 30 ثانية).", fr: "Levier sur P ou N, frein à main serré : maintenez le moteur à environ 2500 tr/min jusqu'à la fin de l'enregistrement (~30 s).", resolve }))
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
        ask: (spec) => ask<Answer>((resolve) => ({ kind: "ask", spec, resolve })),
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
      setStatus({ ar: "جارٍ تهيئة القارئ…", fr: "Initialisation de l'interface…" });
      const e = new Elm327(transport);
      const info = await e.init();
      setElm(e);
      setSim(s);
      setReport(null);
      const proto = info.protocol.replace(/^AUTO,\s*/, "");
      const chip = info.chip ? ` · ${info.chip}` : kind === "sim" ? "" : " · ELM327";
      setStatus({ ar: "متصل", fr: `Connecté · ${transport.name}${chip} · ${proto}` });
      if (!info.chip && kind !== "sim") setError("القارئ ليس بشريحة STN: قد لا تُقرأ كل العقول. (Interface sans puce STN : tous les calculateurs ne seront peut-être pas lus.)");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus({ ar: "غير متصل", fr: "Non connecté" });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    await elm?.close();
    setElm(null);
    setSim(null);
    setStatus({ ar: "غير متصل", fr: "Non connecté" });
  }

  async function runDiagnosis(after: Tab = "report", forceDeep = false) {
    if (!elm) return;
    setBusy(true);
    setError("");
    cancel.current = false;
    try {
      const rep = await diagnose(elm, {
        modules: fullModules ? "full" : "quick",
        deep: deep || forceDeep,
        symptoms,
        vehicle: live.current.vehicle,
        sim,
        cancelled: () => cancel.current,
        onProgress: (pct, l) => setProgress({ pct, label: l }),
        onPhase: instructFor,
      });
      setReport(rep);
      setHistory(loadReports());
      setTab(after);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function clearCodes() {
    if (!elm) return;
    if (!confirm("سيتم مسح أكواد كمبيوتر المحرك ولقطة التجميد. لا تمسح قبل إصلاح السبب. متابعة؟\nEffacer les défauts moteur ?")) return;
    const ok = await elm.clearDtcs();
    alert(ok ? "تم مسح الأكواد. (Défauts effacés)" : "لم يؤكد الكمبيوتر المسح. (Effacement non confirmé)");
  }

  const toggleSymptom = (id: string) => setSymptoms((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const nav = (cls: string) =>
    TABS.map(([k, n, icon]) => (
      <button key={k} className={"tab " + (tab === k ? "active" : "")} onClick={() => setTab(k)} disabled={k === "report" && !report}>
        <Ico name={icon} size={22} />
        <Bi ar={n} />
        {cls === "side" && k === "report" && report && <span className="tag">{report.result.healthScore}</span>}
      </button>
    ));

  const progressBar = progress && (
    <div className="progress">
      <div style={{ width: progress.pct + "%" }} />
      <span>
        {progress.label} — {progress.pct}%
      </span>
    </div>
  );

  return (
    <div className="shell">
      <aside className="side">
        <div className="logo">
          <span className="logo-mark">
            <Ico name="gauge" size={24} />
          </span>
          <div>
            <b>المهندس</b>
            <small>L'Ingénieur · Diagnostic IA</small>
          </div>
        </div>
        {nav("side")}
        <div className="side-foot">
          <Bi ar="للتشخيص فقط" fr="Diagnostic uniquement" />
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <span className="logo-mark mobile-logo">
            <Ico name="gauge" size={22} />
          </span>
          <h1>
            <Bi ar={TABS.find((t) => t[0] === tab)![1]} />
          </h1>
          <span className={"pill " + (elm ? "on" : "")}>
            <span className="dot" />
            <span className="txt">
              <Bi ar={status.ar} fr={status.fr} />
            </span>
          </span>
          {report?.full && (
            <span className="pill car">
              <Ico name="car" size={16} />
              <span className="txt">
                {report.scan.vehicle.label || report.full.make} {report.full.year ?? ""}
              </span>
            </span>
          )}
        </header>

        <div className="content">
          {error && (
            <div className="alert bad">
              <Ico name="alert" />
              <span>{error}</span>
            </div>
          )}
          {progress && tab !== "scan" && (
            <div className="progress slim">
              <div style={{ width: progress.pct + "%" }} />
              <span>
                {progress.label} — {progress.pct}%
              </span>
            </div>
          )}

          {tab === "scan" && (
            <div className="grid2">
              <Card step={1} title="الاتصال بالسيارة">
                {!elm ? (
                  <>
                    <div className="connect-opts">
                      <Btn icon="bluetooth" kind="primary" ar="بلوتوث BLE" fr="Tablette – Bluetooth" onClick={() => connect("ble")} disabled={busy || !bluetoothSupported()} />
                      <Btn icon="usb" kind="alt" ar="USB (الحاسوب)" fr="PC – câble USB" onClick={() => connect("serial")} disabled={busy || !serialSupported()} />
                    </div>
                    {!bluetoothSupported() && !serialSupported() && (
                      <p className="muted">
                        <Bi ar="افتح البرنامج في Chrome أو Edge للاتصال بالقارئ." fr="Ouvrez l'application dans Chrome ou Edge." />
                      </p>
                    )}
                    <div className="sim-box">
                      <label className="field">
                        <Bi ar="أو جرّب المحاكي بسيارة افتراضية" fr="Ou testez avec le simulateur" />
                        <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
                          {SCENARIOS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="muted">{SCENARIOS.find((s) => s.id === scenario)?.description}</p>
                      <Btn icon="sim" ar="تشغيل المحاكي" onClick={() => connect("sim")} disabled={busy} />
                    </div>
                  </>
                ) : (
                  <div className="row wrap">
                    <Btn icon="plug" ar="قطع الاتصال" onClick={disconnect} disabled={busy} />
                    <Btn icon="alert" kind="danger" ar="مسح أكواد المحرك" onClick={clearCodes} disabled={busy} />
                  </div>
                )}
              </Card>

              <Card step={2} title="السيارة">
                <div className="row wrap">
                  <label className="field">
                    <Bi ar="الاسم / الطراز" fr="Modèle" />
                    <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Golf 7 2.0 TDI" />
                  </label>
                </div>
                <div className="row wrap" style={{ marginTop: 10 }}>
                  <label className="field">
                    <Bi ar="الوقود" fr="Carburant" />
                    <select value={fuel} onChange={(e) => setFuel(e.target.value as "gasoline" | "diesel")}>
                      <option value="gasoline">بنزين — Essence</option>
                      <option value="diesel">ديزل — Gasoil</option>
                    </select>
                  </label>
                  <label className="field">
                    <Bi ar="السعة (لتر)" fr="Cylindrée (L)" />
                    <input type="number" step="0.1" min="0.8" max="8" value={displacement} onChange={(e) => setDisplacement(e.target.value)} />
                  </label>
                </div>
                <p className="muted">
                  <Bi ar="الماركة والسنة تُعرف تلقائيًا من رقم الهيكل." fr="Marque et année détectées depuis le VIN." />
                </p>
              </Card>

              <Card step={3} title="ماذا يشتكي الزبون؟" className="span2">
                <div className="chips">
                  {SYMPTOMS.map((s) => (
                    <button key={s.id} className={"chip " + (symptoms.includes(s.id) ? "sel" : "")} onClick={() => toggleSymptom(s.id)}>
                      <Bi ar={s.name} fr={SYMPTOM_FR[s.id]} />
                    </button>
                  ))}
                </div>
              </Card>

              <Card step={4} title="التشخيص" className="span2">
                <div className="row wrap">
                  <Btn icon="scan" kind="primary" big ar="تشخيص شامل: كل العقول + المحرك" disabled={!elm || busy} onClick={() => runDiagnosis()} />
                  <Btn icon="ai" kind="alt" big ar="اسأل المهندس الذكي" disabled={!elm || busy} onClick={() => setTab("agent")} />
                  {busy && progress && <Btn icon="stop" ar="إيقاف" fr="Arrêter" onClick={() => (cancel.current = true)} />}
                </div>
                <div className="row wrap" style={{ marginTop: 12 }}>
                  <label className="check">
                    <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} />
                    <Bi ar="اختبار 2500 دورة (يميّز بين الأسباب المتشابهة)" fr="Test à 2500 tr/min (départage les causes proches)" />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={fullModules} onChange={(e) => setFullModules(e.target.checked)} />
                    <Bi ar="بحث كامل عن كل العناوين (أبطأ، يجد عقولًا غير معروفة)" fr="Balayage complet des adresses (plus lent)" />
                  </label>
                </div>
                {progressBar}
              </Card>

              <ManualEntry
                fuel={fuel}
                displacementL={parseFloat(displacement) || 2.0}
                label={label}
                symptoms={symptoms}
                onDone={(r) => {
                  setReport(r);
                  setHistory(loadReports());
                  setTab("report");
                }}
              />
            </div>
          )}

          {tab === "purchase" && (
            <PurchaseView
              key={report?.id ?? "none"}
              report={report}
              canRun={!!elm}
              busy={busy}
              onRun={() => runDiagnosis("purchase", true)}
              apiKey={apiKey}
              elm={elm}
              sim={sim}
              onChange={(r) => {
                setReport(r);
                setHistory(loadReports());
              }}
            />
          )}
          {tab === "agent" && <AgentChat apiKey={apiKey} host={host} connected={!!elm} />}
          {tab === "report" && report && (
            <Report
              key={report.id}
              report={report}
              apiKey={apiKey}
              elm={elm}
              sim={sim}
              onChange={(r) => {
                setReport(r);
                setHistory(loadReports());
              }}
            />
          )}
          {tab === "live" && <LiveView elm={elm} sim={sim} carLabel={label || report?.full?.make || ""} />}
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
            <div className="stack">
              <Card icon="ai" title="مفتاح Claude API" fr="Clé API Claude">
                <label className="field">
                  <Bi ar="المفتاح (لتشغيل المهندس الذكي وتحديد القطع على الصور)" fr="Clé (ingénieur IA et repérage sur photo)" />
                  <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value.trim())} placeholder="sk-ant-..." dir="ltr" />
                </label>
                <p className="muted">
                  <Bi
                    ar="يُحفظ المفتاح في هذا الجهاز فقط. عند استعمال المهندس الذكي تُرسَل بيانات الفحص والصور (ومنها رقم الهيكل) إلى Anthropic. التحليل المحلي يعمل دون إنترنت."
                    fr="Clé stockée sur cet appareil uniquement. L'ingénieur IA envoie les données et photos à Anthropic. L'analyse locale fonctionne hors ligne."
                  />
                </p>
              </Card>
              <WorkshopSettings />
              <Card icon="settings" title="المظهر" fr="Apparence">
                <div className="row wrap">
                  {[
                    ["auto", "تلقائي", "Auto"],
                    ["dark", "داكن", "Sombre"],
                    ["light", "فاتح", "Clair"],
                  ].map(([k, ar, fr]) => (
                    <button key={k} className={"chip " + (theme === k ? "sel" : "")} onClick={() => setTheme(k)}>
                      <Bi ar={ar} fr={fr} />
                    </button>
                  ))}
                </div>
              </Card>
              {elm && (
                <Card icon="list" title="سجل أوامر الجهاز" fr="Journal de l'interface">
                  <pre className="log" dir="ltr">
                    {elm.log.slice(-80).join("\n")}
                  </pre>
                </Card>
              )}
            </div>
          )}
        </div>
      </div>

      <nav className="bottom-nav">{nav("bottom")}</nav>
      {dialog && <DialogView d={dialog} close={() => setDialog(null)} />}
    </div>
  );
}
