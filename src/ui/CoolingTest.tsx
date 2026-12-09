import { useRef, useState } from "react";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { analyzeCooling, type CoolSample, type CoolingResult } from "../analysis/coolingTest";
import { saveReport, type SavedReport } from "../storage";
import { Bi, Btn, Card, Ico } from "./kit";

const LVL: Record<string, [string, string]> = { ok: ["سليم", "OK"], warn: ["يحتاج فحص", "À contrôler"], bad: ["عطل", "Défaut"], unknown: ["غير محسوم", "Indéterminé"] };

/** Guided cold-start cooling-system test with a live temperature curve. */
export function CoolingTest({ elm, sim, report, onChange }: { elm: Elm327 | null; sim: SimulatorTransport | null; report: SavedReport | null; onChange?: (r: SavedReport) => void }) {
  const [cold, setCold] = useState(true);
  const [running, setRunning] = useState(false);
  const [samples, setSamples] = useState<CoolSample[]>(report?.cooling?.samples ?? []);
  const [result, setResult] = useState<CoolingResult | null>(report?.cooling?.result ?? null);
  const [ac, setAc] = useState(false);
  const [drive, setDrive] = useState(false);
  const run = useRef(false);
  const flags = useRef({ ac: false, drive: false });

  async function start() {
    if (!elm) return;
    run.current = true;
    setRunning(true);
    setResult(null);
    setSamples([]);
    const accel = sim ? 20 : 1;
    if (sim) {
      sim.startColdTest(accel);
      sim.phase = "idle";
    }
    const t0 = Date.now();
    const all: CoolSample[] = [];
    while (run.current) {
      const v = await elm.readLive(["coolant", "rpm", "speed", "iat"]);
      if (v.coolant !== undefined) {
        all.push({ t: Math.round(((Date.now() - t0) / 1000) * accel), temp: v.coolant, rpm: v.rpm, speed: v.speed, iat: v.iat, ac: flags.current.ac });
        setSamples([...all]);
      }
      // live partial verdict: stop suggestion after two fan cycles
      await new Promise((r) => setTimeout(r, sim ? 150 : 1000));
      const dur = all.length ? all[all.length - 1].t : 0;
      if (dur > 40 * 60) run.current = false; // safety stop after 40 min
    }
    if (sim) {
      sim.stopColdTest();
      sim.phase = "idle";
    }
    setRunning(false);
    setAc(false);
    setDrive(false);
    flags.current = { ac: false, drive: false };
    const res = analyzeCooling(all, { coldStart: cold });
    setResult(res);
    if (report) {
      const step = Math.max(1, Math.ceil(all.length / 300));
      const r = { ...report, cooling: { coldStart: cold, samples: all.filter((_, i) => i % step === 0), result: res } };
      saveReport(r);
      onChange?.(r);
    }
  }

  const live = samples.length ? analyzeCooling(samples, { coldStart: cold }) : null;
  const last = samples[samples.length - 1];

  return (
    <Card icon="gauge" title="اختبار نظام التبريد" fr="Test du circuit de refroidissement">
      {!running && !result && (
        <>
          <p style={{ marginTop: 0 }}>
            <Bi
              ar="يسجّل حرارة المحرك من التشغيل وهو بارد حتى تشتغل المروحة مرتين (حوالي 15 دقيقة)، ثم يحكم على الثرموستات والمروحة والرادياتير ومضخة الماء والحساس."
              fr="Enregistre la température depuis un démarrage à froid jusqu'à deux cycles du ventilateur (~15 min), puis juge calorstat, ventilateur, radiateur, pompe et sonde."
            />
          </p>
          <label className="check" style={{ maxWidth: 520 }}>
            <input type="checkbox" checked={cold} onChange={(e) => setCold(e.target.checked)} />
            <Bi ar="المحرك بارد (متوقف 4 ساعات على الأقل)" fr="Moteur froid (arrêté depuis au moins 4 h)" />
          </label>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <Btn kind="primary" icon="live" ar="شغّل المحرك ثم ابدأ الاختبار" fr="Démarrer le moteur puis le test" disabled={!elm} onClick={start} />
          </div>
          {!elm && (
            <p className="muted">
              <Bi ar="اتصل بالسيارة أولًا." fr="Connectez d'abord le véhicule." />
            </p>
          )}
        </>
      )}

      {(running || samples.length > 0) && (
        <>
          {running && (
            <div className="cool-live">
              <div className="cool-temp" dir="ltr">
                {last ? last.temp.toFixed(0) : "—"}
                <small>°C</small>
              </div>
              <div className="cool-meta">
                <Bi ar={`المدة ${Math.floor((last?.t ?? 0) / 60)} د`} fr={`${Math.floor((last?.t ?? 0) / 60)} min`} />
                {live?.thermostatOpenC && <span className="tag ok">الثرموستات فتح ~{live.thermostatOpenC}°C</span>}
                {live && live.fanCycles.length > 0 && <span className="tag ok">المروحة اشتغلت ×{live.fanCycles.length}</span>}
                {last && last.temp >= 105 && <span className="tag bad">حرارة مرتفعة جدًا! · Surchauffe</span>}
              </div>
              <div className="row wrap">
                <Btn
                  icon="settings"
                  kind={ac ? "primary" : "default"}
                  ar={ac ? "المكيف يعمل" : "شغّلت المكيف"}
                  fr="Clim"
                  onClick={() => {
                    flags.current.ac = !ac;
                    setAc(!ac);
                    if (sim?.thermal) sim.thermal.ac = !ac;
                  }}
                />
                <Btn
                  icon="car"
                  kind={drive ? "primary" : "default"}
                  ar={drive ? "في الطريق" : "خرجت للطريق"}
                  fr="Essai routier"
                  onClick={() => {
                    flags.current.drive = !drive;
                    setDrive(!drive);
                    if (sim) sim.phase = !drive ? "drive" : "idle";
                  }}
                />
                <Btn kind="danger" icon="stop" ar="إنهاء الاختبار" fr="Terminer" onClick={() => (run.current = false)} />
              </div>
              {live && live.fanCycles.length >= 2 && (
                <div className="alert info">
                  <Ico name="check" /> <Bi ar="المروحة اشتغلت مرتين: يمكنك إنهاء الاختبار." fr="Deux cycles du ventilateur : vous pouvez terminer." />
                </div>
              )}
            </div>
          )}
          <TempChart samples={samples} />
        </>
      )}

      {result && !running && (
        <>
          <div className={"cool-verdict " + result.verdict.level}>
            <b>
              <Bi ar={result.verdict.ar} fr={result.verdict.fr} />
            </b>
            <span className="muted">
              {Math.round(result.durationS / 60)} min · {result.startTemp}→{result.maxTemp}°C
            </span>
          </div>
          <ul className="findings" style={{ marginTop: 10 }}>
            {result.items.map((it) => (
              <li key={it.id} className={it.level === "unknown" ? "info" : it.level}>
                <span className="fi">
                  <Ico name={it.level === "ok" ? "check" : it.level === "unknown" ? "list" : "alert"} size={16} />
                </span>
                <div>
                  <b>
                    <Bi ar={`${it.ar}: ${LVL[it.level][0]}`} fr={`${it.fr} : ${LVL[it.level][1]}`} />
                  </b>
                  <span className="det">{it.detail}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="muted">
            <Bi
              ar="السكانير لا يرى التسريبات ولا مستوى الماء. لتأكيد جوان الرأس: اختبار CO2 في خزان الماء واختبار ضغط التبريد."
              fr="Le scanner ne voit ni fuites ni niveau. Pour le joint de culasse : test CO2 et test de pression."
            />
          </p>
          <div className="noprint">
            <Btn icon="live" ar="إعادة الاختبار" fr="Refaire le test" disabled={!elm} onClick={start} />
          </div>
        </>
      )}
    </Card>
  );
}

function TempChart({ samples }: { samples: CoolSample[] }) {
  if (samples.length < 2) return null;
  const W = 640;
  const H = 220;
  const tMax = Math.max(600, samples[samples.length - 1].t);
  const lo = 0;
  const hi = 120;
  const x = (t: number) => (t / tMax) * W;
  const y = (v: number) => H - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H;
  const pts = samples.map((p) => `${x(p.t).toFixed(1)},${y(p.temp).toFixed(1)}`).join(" ");
  const driveBands: [number, number][] = [];
  let startT: number | null = null;
  for (const p of samples) {
    const d = (p.speed ?? 0) >= 10;
    if (d && startT === null) startT = p.t;
    if (!d && startT !== null) (driveBands.push([startT, p.t]), (startT = null));
  }
  if (startT !== null) driveBands.push([startT, samples[samples.length - 1].t]);
  return (
    <div className="cool-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="cool-chart" preserveAspectRatio="none">
        {driveBands.map(([a, b], i) => (
          <rect key={i} x={x(a)} y="0" width={Math.max(1, x(b) - x(a))} height={H} className="cc-drive" />
        ))}
        {[
          [80, "cc-l80"],
          [90, "cc-l90"],
          [100, "cc-l100"],
          [105, "cc-l105"],
        ].map(([v, c]) => (
          <line key={v} x1="0" x2={W} y1={y(v as number)} y2={y(v as number)} className={"cc-line " + c} />
        ))}
        <polyline points={pts} fill="none" className="cc-curve" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="cc-legend">
        <span>80°C</span>
        <span>90°C</span>
        <span className="hot">100°C</span>
        <span className="vhot">105°C</span>
        <span className="drv">
          <i /> <Bi ar="في الطريق" fr="Sur route" />
        </span>
        <span className="muted" dir="ltr">
          0 → {Math.round(tMax / 60)} min
        </span>
      </div>
    </div>
  );
}
