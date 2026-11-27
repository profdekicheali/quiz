import { useEffect, useRef, useState } from "react";
import { Elm327 } from "./obd/elm327";
import { bluetoothSupported, connectBluetooth, connectSerial, serialSupported } from "./obd/transport";
import { SCENARIOS, SimulatorTransport } from "./obd/simulator";
import { analyze } from "./analysis/engine";
import { runScan } from "./analysis/scanner";
import type { Phase } from "./analysis/types";
import { SYMPTOMS } from "./kb/symptoms";
import { Report } from "./ui/Report";
import { LiveView } from "./ui/LiveView";
import { getPref, loadReports, saveReport, deleteReport, setPref, type SavedReport } from "./storage";

type Tab = "scan" | "live" | "report" | "history" | "settings";

export default function App() {
  const [elm, setElm] = useState<Elm327 | null>(null);
  const [sim, setSim] = useState<SimulatorTransport | null>(null);
  const [status, setStatus] = useState("غير متصل");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("scan");
  const [scenario, setScenario] = useState(SCENARIOS[0].id);
  const [progress, setProgress] = useState<{ pct: number; label: string } | null>(null);
  const [phasePrompt, setPhasePrompt] = useState<{ phase: Phase; resolve: () => void } | null>(null);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [displacement, setDisplacement] = useState(getPref("disp", "2.0"));
  const [label, setLabel] = useState(getPref("label", ""));
  const [report, setReport] = useState<SavedReport | null>(null);
  const [history, setHistory] = useState<SavedReport[]>(() => loadReports());
  const [apiKey, setApiKey] = useState(getPref("apiKey"));
  const cancel = useRef({ cancelled: false });

  useEffect(() => setPref("disp", displacement), [displacement]);
  useEffect(() => setPref("label", label), [label]);
  useEffect(() => setPref("apiKey", apiKey), [apiKey]);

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
        s = new SimulatorTransport(SCENARIOS.find((x) => x.id === scenario)!, Date.now() % 1000);
        transport = s;
      }
      setStatus("جارٍ تهيئة القارئ والبحث عن بروتوكول السيارة…");
      const e = new Elm327(transport);
      const info = await e.init();
      setElm(e);
      setSim(s);
      setStatus(`متصل: ${transport.name} — ${info.protocol.replace(/^AUTO,\s*/, "")}`);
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

  async function scan(deep: boolean) {
    if (!elm) return;
    setBusy(true);
    setError("");
    cancel.current = { cancelled: false };
    try {
      const data = await runScan(elm, {
        deep,
        idleSeconds: sim ? 8 : 20,
        highSeconds: sim ? 8 : 20,
        o2Seconds: sim ? 6 : 8,
        vehicle: { displacementL: parseFloat(displacement) || 2.0, fuel: "gasoline", label: label || undefined },
        symptoms,
        signal: cancel.current,
        onProgress: (pct, l) => setProgress({ pct, label: l }),
        onPhase: (phase) => {
          if (sim) {
            sim.phase = phase;
            return Promise.resolve();
          }
          if (phase === "idle") return Promise.resolve();
          return new Promise<void>((resolve) => setPhasePrompt({ phase, resolve }));
        },
      });
      const result = analyze(data);
      const rep: SavedReport = { id: data.date, scan: data, result };
      saveReport(rep);
      setHistory(loadReports());
      setReport(rep);
      setTab("report");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
      setPhasePrompt(null);
    }
  }

  async function clearCodes() {
    if (!elm) return;
    if (!confirm("سيتم مسح الأكواد ولقطة التجميد وإعادة ضبط أنظمة المراقبة. لا تمسح قبل إصلاح السبب. متابعة؟")) return;
    const ok = await elm.clearDtcs();
    alert(ok ? "تم مسح الأكواد. أعد الفحص بعد دورة قيادة." : "لم يؤكد الكمبيوتر المسح (أطفئ المحرك واترك المفتاح على ON).");
  }

  const toggleSymptom = (id: string) => setSymptoms((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img src="./icon.svg" alt="" width={34} height={34} />
          <div>
            <h1>محلل OBD الذكي</h1>
            <small>لا يقرأ الأكواد فقط… بل يحدد السبب الجذري</small>
          </div>
        </div>
        <div className={"conn " + (elm ? "on" : "off")}>{status}</div>
      </header>

      <nav className="tabs">
        {(
          [
            ["scan", "الفحص"],
            ["live", "البيانات الحية"],
            ["report", "التقرير"],
            ["history", "السجل"],
            ["settings", "الإعدادات"],
          ] as [Tab, string][]
        ).map(([k, n]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)} disabled={k === "report" && !report}>
            {n}
          </button>
        ))}
      </nav>

      {error && <div className="alert bad">{error}</div>}

      {tab === "scan" && (
        <main className="grid">
          <section className="card">
            <h2>1. الاتصال بالقارئ</h2>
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
                  مسح الأكواد
                </button>
              </div>
            )}
          </section>

          <section className="card">
            <h2>2. بيانات السيارة</h2>
            <div className="row wrap">
              <label>
                الاسم/الطراز
                <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="مثال: كامري 2018" />
              </label>
              <label>
                سعة المحرك (لتر)
                <input type="number" step="0.1" min="0.8" max="8" value={displacement} onChange={(e) => setDisplacement(e.target.value)} />
              </label>
            </div>
            <p className="muted">السعة تُستخدم لحساب الكفاءة الحجمية والتحقق من صحة قراءة حساس MAF.</p>
          </section>

          <section className="card wide">
            <h2>3. ماذا تلاحظ في السيارة؟ (اختياري — يرفع دقة التحليل)</h2>
            <div className="chips">
              {SYMPTOMS.map((s) => (
                <button key={s.id} className={"chip " + (symptoms.includes(s.id) ? "sel" : "")} onClick={() => toggleSymptom(s.id)}>
                  {s.name}
                </button>
              ))}
            </div>
          </section>

          <section className="card wide">
            <h2>4. ابدأ الفحص</h2>
            <div className="row wrap">
              <button className="primary big" disabled={!elm || busy} onClick={() => scan(false)}>
                فحص سريع (≈30 ث)
              </button>
              <button className="primary big alt" disabled={!elm || busy} onClick={() => scan(true)}>
                فحص عميق + اختبار 2500 دورة
              </button>
              {busy && progress && (
                <button onClick={() => (cancel.current.cancelled = true)}>إيقاف</button>
              )}
            </div>
            <p className="muted">
              الفحص العميق يميّز بين الأسباب المتشابهة (مثل تسريب الهواء مقابل حساس MAF) ويختبر المحفز وحساسات الأكسجين. يتطلب أن يكون المحرك دافئًا والسيارة متوقفة على وضع P.
            </p>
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

      {tab === "live" && <LiveView elm={elm} sim={sim} />}

      {tab === "report" && report && (
        <Report
          report={report}
          apiKey={apiKey}
          onAi={(text) => {
            const r = { ...report, ai: text };
            setReport(r);
            saveReport(r);
            setHistory(loadReports());
          }}
        />
      )}

      {tab === "history" && (
        <main className="card">
          <h2>سجل الفحوصات</h2>
          {history.length === 0 && <p className="muted">لا توجد فحوصات محفوظة بعد.</p>}
          <ul className="history">
            {history.map((h, i) => {
              const prev = history.slice(i + 1).find((x) => x.scan.vehicle.vin && x.scan.vehicle.vin === h.scan.vehicle.vin);
              const delta = prev ? h.result.healthScore - prev.result.healthScore : null;
              return (
                <li key={h.id}>
                  <button
                    className="link"
                    onClick={() => {
                      setReport(h);
                      setTab("report");
                    }}
                  >
                    <b>{h.scan.vehicle.label || h.scan.vehicle.vin || "سيارة"}</b> — {new Date(h.scan.date).toLocaleString("ar")}
                  </button>
                  <span className={"score s" + Math.floor(h.result.healthScore / 25)}>{h.result.healthScore}</span>
                  {delta !== null && delta !== 0 && <span className={delta > 0 ? "up" : "down"}>{delta > 0 ? `▲${delta}` : `▼${-delta}`}</span>}
                  <span className="muted">{h.result.dtcs.map((d) => d.code).join(" ") || "بدون أكواد"}</span>
                  <button
                    className="icon"
                    title="حذف"
                    onClick={() => {
                      deleteReport(h.id);
                      setHistory(loadReports());
                    }}
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        </main>
      )}

      {tab === "settings" && (
        <main className="card">
          <h2>الإعدادات</h2>
          <label>
            مفتاح Claude API (اختياري — لرأي خبير إضافي بالذكاء الاصطناعي)
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value.trim())} placeholder="sk-ant-..." dir="ltr" />
          </label>
          <p className="muted">
            يُحفظ المفتاح في هذا المتصفح فقط، ويُرسَل مباشرة إلى Anthropic مع بيانات الفحص (ومنها رقم الهيكل VIN) عند الضغط على زر التحليل بالذكاء الاصطناعي. محرك التحليل الأساسي يعمل بالكامل دون إنترنت.
          </p>
          {elm && (
            <>
              <h3>سجل أوامر القارئ</h3>
              <pre className="log" dir="ltr">{elm.log.slice(-60).join("\n")}</pre>
            </>
          )}
        </main>
      )}

      {phasePrompt && (
        <div className="modal">
          <div className="card">
            <h2>اختبار 2500 دورة</h2>
            <p>والسيارة على وضع P (أو N) وفرامل اليد مشدودة: اضغط دواسة البنزين برفق وثبّت عداد الدورات عند حوالي 2500 دورة.</p>
            <p>اضغط «جاهز» عند الثبات، واستمر بالتثبيت حوالي 30 ثانية حتى ينتهي التسجيل.</p>
            <button
              className="primary big"
              onClick={() => {
                phasePrompt.resolve();
                setPhasePrompt(null);
              }}
            >
              جاهز
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
