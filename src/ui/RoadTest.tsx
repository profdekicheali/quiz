import { useRef, useState } from "react";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { analyzeRoad, classify, ROAD_STEPS, type RoadResult, type RoadSample } from "../analysis/roadTest";
import { saveReport, type SavedReport } from "../storage";
import { ROAD_KEYS } from "./roadKeys";
import { Bi, Btn, Card, Ico } from "./kit";

const LVL: Record<string, [string, string]> = { ok: ["سليم", "OK"], warn: ["يحتاج فحص", "À contrôler"], bad: ["عطل", "Défaut"], unknown: ["غير محسوم", "Indéterminé"] };
const STATE: Record<string, [string, string]> = { idle: ["خمول", "Ralenti"], cruise: ["سرعة ثابتة", "Stabilisé"], accel: ["تسارع", "Accélération"], overrun: ["نزول بدون بنزين", "Frein moteur"], other: ["سير", "Roulage"] };

/** Speak an instruction: Arabic voice if the device has one, else French. */
function speak(ar: string, fr: string) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const voices = synth.getVoices();
    const arV = voices.find((v) => v.lang.toLowerCase().startsWith("ar"));
    const frV = voices.find((v) => v.lang.toLowerCase().startsWith("fr"));
    const u = new SpeechSynthesisUtterance(arV || !frV ? ar : fr);
    u.lang = arV ? arV.lang : frV ? frV.lang : "ar";
    if (arV) u.voice = arV;
    else if (frV) u.voice = frV;
    synth.cancel();
    synth.speak(u);
  } catch {
    /* speech not available */
  }
}

export function RoadTest({ elm, sim, report, onChange }: { elm: Elm327 | null; sim: SimulatorTransport | null; report: SavedReport; onChange?: (r: SavedReport) => void }) {
  const fuel = report.scan.vehicle.fuel;
  const [manual, setManual] = useState(true);
  const [voice, setVoice] = useState(true);
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState<{ speed: number; rpm: number; state: string; t: number }>({ speed: 0, rpm: 0, state: "idle", t: 0 });
  const [step, setStep] = useState(0);
  const [marksN, setMarksN] = useState(0);
  const [result, setResult] = useState<RoadResult | null>(report.road?.result ?? null);
  const run = useRef(false);
  const marks = useRef<number[]>([]);
  const lastT = useRef(0);

  async function start() {
    if (!elm) return;
    run.current = true;
    marks.current = [];
    setMarksN(0);
    setResult(null);
    setRunning(true);
    setStep(0);
    const accel = sim ? 4 : 1;
    if (sim) sim.startRoadTest(accel);
    if (voice) speak(ROAD_STEPS[0].ar, ROAD_STEPS[0].fr);
    const t0 = Date.now();
    const samples: RoadSample[] = [];
    let cur = 0;
    while (run.current) {
      const v = await elm.readLive(ROAD_KEYS(fuel));
      const t = ((Date.now() - t0) / 1000) * accel;
      lastT.current = t;
      samples.push({ t, v });
      const st = classify(samples.slice(-3));
      // advance the guided step when the data shows it is done
      if (samples.length % 3 === 0) {
        const cov = analyzeRoad(samples, { fuel, displacementL: report.scan.vehicle.displacementL, manual }).coverage;
        while (cur < ROAD_STEPS.length && ROAD_STEPS[cur].done(cov, v.speed ?? 0)) {
          cur++;
          if (cur < ROAD_STEPS.length && voice) speak(ROAD_STEPS[cur].ar, ROAD_STEPS[cur].fr);
          if (cur === ROAD_STEPS.length && voice) speak("انتهت تجربة الطريق. يمكنك الإيقاف.", "Essai terminé. Vous pouvez arrêter.");
        }
        setStep(cur);
      }
      setNow({ speed: Math.round(v.speed ?? 0), rpm: Math.round(v.rpm ?? 0), state: st[st.length - 1], t });
      if (sim && t > 470) run.current = false;
      await new Promise((r) => setTimeout(r, sim ? 30 : 200));
    }
    if (sim) sim.stopRoadTest();
    setRunning(false);
    const res = analyzeRoad(samples, { fuel, displacementL: report.scan.vehicle.displacementL, manual, marks: marks.current });
    setResult(res);
    const stepN = Math.max(1, Math.ceil(samples.length / 400));
    const trace = samples.filter((_, i) => i % stepN === 0).map((x) => ({ t: Math.round(x.t), speed: Math.round(x.v.speed ?? 0), rpm: Math.round(x.v.rpm ?? 0) }));
    const r = { ...report, road: { result: res, trace } };
    // the measured consumption also feeds the buy/sell report
    if (res.consumption && !r.purchase?.consumption?.measured) r.purchase = { checklist: r.purchase?.checklist ?? {}, ...r.purchase, consumption: { ...r.purchase?.consumption, measured: res.consumption } };
    saveReport(r);
    onChange?.(r);
  }

  return (
    <Card icon="car" title="تجربة الطريق الشاملة" fr="Essai routier complet">
      {!running && !result && (
        <>
          <p style={{ marginTop: 0 }}>
            <Bi
              ar="سُق 10 إلى 15 دقيقة، والبرنامج يسجّل كل شيء ويحلله وحده: ضغط الريل والتيربو تحت الحمل (ديزل)، تصحيحات الوقود والهواء والشرارة (بنزين)، انزلاق الكلتش، الحرارة، الشحن، والاستهلاك الحقيقي."
              fr="Roulez 10 à 15 minutes : le programme enregistre tout et l'analyse seul (rail, turbo, mélange, avance, embrayage, température, charge, consommation)."
            />
          </p>
          <div className="alert bad">
            <Ico name="alert" />
            <Bi
              ar="السلامة أولًا: لا تنظر إلى الشاشة وأنت تسوق. التعليمات بالصوت، والبرنامج يكتشف ما تفعله وحده. التسارع القوي فقط في طريق آمن وفارغ، والأفضل أن يمسك التابلت شخص آخر."
              fr="Sécurité : ne regardez pas l'écran en conduisant. Consignes vocales, détection automatique. Accélérations fortes uniquement sur route sûre et dégagée."
            />
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <label className="check">
              <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} />
              <Bi ar="علبة سرعات عادية (يدوية)" fr="Boîte manuelle" />
            </label>
            <label className="check">
              <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />
              <Bi ar="التعليمات بالصوت" fr="Consignes vocales" />
            </label>
          </div>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <Btn kind="primary" big icon="car" ar="ابدأ تجربة الطريق" fr="Démarrer l'essai routier" disabled={!elm} onClick={start} />
          </div>
        </>
      )}

      {running && (
        <div className="road-live">
          <div className="road-step">
            <span className="road-step-n">
              {Math.min(step + 1, ROAD_STEPS.length)}/{ROAD_STEPS.length}
            </span>
            <b>{step < ROAD_STEPS.length ? <Bi ar={ROAD_STEPS[step].ar} fr={ROAD_STEPS[step].fr} /> : <Bi ar="انتهت الخطوات. أوقف التجربة." fr="Étapes terminées. Arrêtez l'essai." />}</b>
          </div>
          <div className="road-steps">
            {ROAD_STEPS.map((s, i) => (
              <span key={s.id} className={"rs " + (i < step ? "done" : i === step ? "cur" : "")}>
                {i < step ? "✓" : i + 1}
              </span>
            ))}
          </div>
          <div className="road-gauges">
            <div>
              <b dir="ltr">{now.speed}</b>
              <small>km/h</small>
            </div>
            <div>
              <b dir="ltr">{now.rpm}</b>
              <small>rpm</small>
            </div>
            <div>
              <span className={"tag state-" + now.state}>
                {STATE[now.state][0]} · {STATE[now.state][1]}
              </span>
              <small dir="ltr">{Math.floor(now.t / 60)}:{String(Math.floor(now.t % 60)).padStart(2, "0")}</small>
            </div>
          </div>
          <button
            className="road-mark"
            onClick={() => {
              marks.current.push(lastT.current);
              setMarksN(marks.current.length);
              if (voice) speak("تم تسجيل العلامة", "Repère enregistré");
            }}
          >
            📍 <Bi ar={`علامة: العطل يظهر الآن ${marksN ? `(${marksN})` : ""}`} fr="Repère : le défaut apparaît maintenant" />
          </button>
          <Btn kind="danger" icon="stop" ar="إنهاء التجربة" fr="Terminer l'essai" onClick={() => (run.current = false)} />
        </div>
      )}

      {result && !running && <RoadResultView r={result} trace={report.road?.trace} />}
      {result && !running && (
        <div className="noprint" style={{ marginTop: 10 }}>
          <Btn icon="car" ar="إعادة التجربة" fr="Refaire l'essai" disabled={!elm} onClick={start} />
        </div>
      )}
    </Card>
  );
}

export function RoadResultView({ r, trace }: { r: RoadResult; trace?: { t: number; speed: number; rpm: number }[] }) {
  return (
    <div>
      <div className={"cool-verdict " + r.verdict.level}>
        <b>
          <Bi ar={r.verdict.ar} fr={r.verdict.fr} />
        </b>
        <span className="muted" dir="ltr">
          {Math.round(r.durationS / 60)} min · {r.km} km · max {r.maxSpeed} km/h
        </span>
      </div>
      <div className="kpis" style={{ marginTop: 10 }}>
        <span className="kpi">
          <b>{r.coverage.accelEvents}</b> <Bi ar="تسارعات قوية" fr="accélérations" />
        </span>
        <span className="kpi">
          <b>{Math.round(r.coverage.cruiseS / 60)}</b> <Bi ar="د سرعة ثابتة" fr="min stabilisé" />
        </span>
        <span className="kpi">
          <b>{Math.round(r.coverage.idleS / 60)}</b> <Bi ar="د خمول" fr="min ralenti" />
        </span>
        {r.consumption && (
          <span className="kpi">
            <b dir="ltr">{r.consumption.l100}</b> <Bi ar="ل/100 كم" fr="L/100 km" />
          </span>
        )}
      </div>
      {trace && trace.length > 2 && <RoadChart trace={trace} marks={r.marks.map((m) => m.t)} />}
      <ul className="findings" style={{ marginTop: 10 }}>
        {r.sections.map((x) => (
          <li key={x.id} className={x.level === "unknown" ? "info" : x.level}>
            <span className="fi">
              <Ico name={x.level === "ok" ? "check" : x.level === "unknown" ? "list" : "alert"} size={16} />
            </span>
            <div>
              <b>
                <Bi ar={`${x.ar}: ${LVL[x.level][0]}`} fr={`${x.fr} : ${LVL[x.level][1]}`} />
              </b>
              <span className="det">{x.detail}</span>
            </div>
          </li>
        ))}
      </ul>
      {r.marks.length > 0 && (
        <>
          <h4 style={{ margin: "14px 0 6px" }}>
            <Bi ar="📍 العلامات (لحظات ظهور العطل)" fr="Repères (moments du défaut)" />
          </h4>
          <ul className="findings">
            {r.marks.map((m, i) => (
              <li key={i} className={m.findings.length ? "warn" : "ok"}>
                <span className="fi">📍</span>
                <div>
                  <b dir="ltr">{Math.floor(m.t / 60)}:{String(Math.floor(m.t % 60)).padStart(2, "0")} — {m.values}</b>
                  <span className="det">{m.findings.length ? m.findings.join("، ") : "لا شيء غير طبيعي في القيم المقروءة لحظتها (قد يكون العطل ميكانيكيًا أو في عقل آخر)."}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function RoadChart({ trace, marks }: { trace: { t: number; speed: number; rpm: number }[]; marks: number[] }) {
  const W = 640;
  const H = 180;
  const tMax = trace[trace.length - 1].t || 1;
  const x = (t: number) => (t / tMax) * W;
  const sp = trace.map((p) => `${x(p.t).toFixed(1)},${(H - (p.speed / 140) * H).toFixed(1)}`).join(" ");
  const rp = trace.map((p) => `${x(p.t).toFixed(1)},${(H - (p.rpm / 5000) * H).toFixed(1)}`).join(" ");
  return (
    <div className="cool-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="cool-chart" preserveAspectRatio="none" style={{ height: 190 }}>
        {marks.map((m, i) => (
          <line key={i} x1={x(m)} x2={x(m)} y1="0" y2={H} className="mc-mark" />
        ))}
        <polyline points={rp} fill="none" stroke="var(--data)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
        <polyline points={sp} fill="none" stroke="var(--accent)" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="cc-legend">
        <span style={{ color: "var(--accent)" }}>— km/h</span>
        <span style={{ color: "var(--data)" }}>— rpm</span>
        <span style={{ color: "var(--warn)" }}>📍</span>
        <span className="muted" dir="ltr">
          0 → {Math.round(tMax / 60)} min
        </span>
      </div>
    </div>
  );
}
