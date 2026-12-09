import { useEffect, useMemo, useRef, useState } from "react";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { PID_BY_KEY, PIDS, type LiveKey } from "../obd/pids";
import { Bi, Btn, Card, Ico } from "./kit";

const DEFAULT: LiveKey[] = ["rpm", "coolant", "stft1", "ltft1", "maf", "o2b1s1", "o2b1s2", "moduleVoltage"];
const DIESEL_DEFAULT: LiveKey[] = ["rpm", "coolant", "railCmd", "railAct", "boostCmd", "boostAct", "egrError", "dpfDelta", "maf", "moduleVoltage"];
const MAX_POINTS = 120;
const COLORS = ["#ff5a24", "#3fb4f4", "#2fcf7a", "#f2b33a", "#b07cff", "#ff5c9a", "#22d3c5", "#9aa8bb", "#e8e04a", "#ff8a50"];
const REC_KEY = "obd.recordings.v1";

export interface Recording {
  id: string;
  date: string;
  label: string;
  keys: LiveKey[];
  t: number[];
  data: Partial<Record<LiveKey, (number | null)[]>>;
  marks: number[];
}

function loadRecordings(): Recording[] {
  try {
    return JSON.parse(localStorage.getItem(REC_KEY) ?? "[]");
  } catch {
    return [];
  }
}
function storeRecordings(r: Recording[]) {
  try {
    localStorage.setItem(REC_KEY, JSON.stringify(r.slice(0, 8)));
  } catch {
    /* storage full or unavailable */
  }
}

export function LiveView({ elm, sim, carLabel }: { elm: Elm327 | null; sim: SimulatorTransport | null; carLabel?: string }) {
  const [keys, setKeys] = useState<LiveKey[]>(DEFAULT);
  const [running, setRunning] = useState(false);
  const [series, setSeries] = useState<Partial<Record<LiveKey, number[]>>>({});
  const [hz, setHz] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [recordings, setRecordings] = useState<Recording[]>(() => loadRecordings());
  const [open, setOpen] = useState<Recording | null>(null);
  const runRef = useRef(false);
  const recRef = useRef<Recording | null>(null);
  const t0Ref = useRef(0);

  useEffect(() => () => void (runRef.current = false), []);
  // pick sensible defaults for this engine: only what the car supports
  useEffect(() => {
    if (!elm) return;
    const diesel = elm.isSupported(0x6d) && elm.supported.size > 0;
    setKeys((diesel ? DIESEL_DEFAULT : DEFAULT).filter((k) => elm.isSupported(PID_BY_KEY[k].pid)));
  }, [elm]);

  async function start() {
    if (!elm) return;
    runRef.current = true;
    setRunning(true);
    setSeries({});
    let frames = 0;
    let t0 = performance.now();
    while (runRef.current) {
      const v = await elm.readLive(keys);
      setSeries((s) => {
        const n = { ...s };
        for (const k of keys) {
          if (v[k] === undefined) continue;
          n[k] = [...(n[k] ?? []), v[k]!].slice(-MAX_POINTS);
        }
        return n;
      });
      const rec = recRef.current;
      if (rec) {
        const t = (Date.now() - t0Ref.current) / 1000;
        rec.t.push(Math.round(t * 10) / 10);
        for (const k of rec.keys) (rec.data[k] ??= []).push(v[k] ?? null);
        setRecSecs(Math.round(t));
      }
      frames++;
      const dt = performance.now() - t0;
      if (dt > 2000) {
        setHz(Math.round((frames / dt) * 10000) / 10);
        frames = 0;
        t0 = performance.now();
      }
      if (sim) await new Promise((r) => setTimeout(r, 100));
    }
  }

  function stop() {
    if (recRef.current) stopRecording();
    runRef.current = false;
    setRunning(false);
  }

  function startRecording() {
    t0Ref.current = Date.now();
    recRef.current = { id: new Date().toISOString(), date: new Date().toISOString(), label: carLabel ?? "", keys: [...keys], t: [], data: {}, marks: [] };
    setRecSecs(0);
    setRecording(true);
  }

  function stopRecording() {
    const rec = recRef.current;
    recRef.current = null;
    setRecording(false);
    if (!rec || rec.t.length < 2) return;
    const all = [rec, ...recordings];
    setRecordings(all);
    storeRecordings(all);
    setOpen(rec);
  }

  const toggle = (k: LiveKey) => setKeys((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));

  return (
    <div>
      {!elm ? (
        <Card icon="plug" title="القيم الحية" fr="Paramètres en temps réel">
          <Bi ar="اتصل بالقارئ أولًا من تبويب «الفحص». يمكنك مراجعة التسجيلات السابقة في الأسفل." fr="Connectez l'interface (onglet Diagnostic). Les enregistrements sont consultables ci-dessous." />
        </Card>
      ) : (
        <>
          <Card
            icon="live"
            title="القيم الحية"
            fr="Paramètres en temps réel"
            actions={
              <div className="row wrap">
                {!running ? <Btn kind="primary" icon="live" ar="بدء القراءة" fr="Démarrer" onClick={start} disabled={!keys.length} /> : <Btn icon="stop" ar="إيقاف" fr="Arrêter" onClick={stop} />}
                {running && !recording && <Btn kind="alt" icon="live" ar="● تسجيل" fr="Enregistrer" onClick={startRecording} />}
                {recording && (
                  <>
                    <Btn icon="pin" ar="علامة الآن" fr="Marquer l'instant" onClick={() => recRef.current?.marks.push(recRef.current.t[recRef.current.t.length - 1] ?? 0)} />
                    <Btn kind="danger" icon="stop" ar={`إنهاء التسجيل (${recSecs} ث)`} fr="Terminer" onClick={stopRecording} />
                  </>
                )}
                {sim && (
                  <select defaultValue={sim.phase} onChange={(e) => (sim.phase = e.target.value as typeof sim.phase)} style={{ width: "auto" }}>
                    <option value="idle">خمول · Ralenti</option>
                    <option value="high">2500 دورة · tr/min</option>
                  </select>
                )}
              </div>
            }
          >
            {recording && (
              <div className="alert bad rec-banner">
                <span className="rec-dot" /> <Bi ar={`جارٍ التسجيل… ${recSecs} ثانية. اضغط «علامة الآن» لحظة ظهور العطل.`} fr={`Enregistrement… ${recSecs} s. « Marquer » au moment du défaut.`} />
              </div>
            )}
            {running && <p className="muted" style={{ marginTop: 0 }}>{hz} / s</p>}
            <div className="chips">
              {PIDS.filter((p) => elm.isSupported(p.pid)).map((p) => (
                <button key={p.key} disabled={running} className={"chip " + (keys.includes(p.key) ? "sel" : "")} onClick={() => toggle(p.key)}>
                  {p.name}
                </button>
              ))}
            </div>
          </Card>
          <section className="tiles">
            {keys.map((k) => {
              const def = PID_BY_KEY[k];
              const s = series[k] ?? [];
              const last = s[s.length - 1];
              return (
                <div key={k} className="tile">
                  <div className="tname">{def.name}</div>
                  <div className="tval">
                    {last === undefined ? "—" : formatVal(last)} <small>{def.unit}</small>
                  </div>
                  <Spark data={s} min={def.min} max={def.max} />
                </div>
              );
            })}
          </section>
        </>
      )}

      {open && <Playback rec={open} onClose={() => setOpen(null)} />}

      <Card icon="list" title="التسجيلات" fr="Enregistrements">
        {recordings.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            <Bi ar="لا توجد تسجيلات. ابدأ القراءة ثم اضغط «● تسجيل» أثناء تجربة الطريق." fr="Aucun enregistrement. Démarrez la lecture puis « Enregistrer » pendant l'essai routier." />
          </p>
        ) : (
          <ul className="history">
            {recordings.map((r) => (
              <li key={r.id}>
                <button className="link" onClick={() => setOpen(r)}>
                  <b>{r.label || "تسجيل"}</b> — {new Date(r.date).toLocaleString("fr-FR")} · {Math.round(r.t[r.t.length - 1] ?? 0)} s · {r.keys.length} قيم
                </button>
                {r.marks.length > 0 && <span className="tag warn">📍 {r.marks.length}</span>}
                <button
                  className="icon-btn"
                  title="حذف"
                  onClick={() => {
                    const all = recordings.filter((x) => x.id !== r.id);
                    setRecordings(all);
                    storeRecordings(all);
                    if (open?.id === r.id) setOpen(null);
                  }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/** Replay a recording: all values on one chart (each scaled to its own range), a cursor, and values at the cursor. */
function Playback({ rec, onClose }: { rec: Recording; onClose: () => void }) {
  const n = rec.t.length;
  const [cursor, setCursor] = useState(rec.marks.length ? nearest(rec.t, rec.marks[0]) : n - 1);
  const [hidden, setHidden] = useState<Set<LiveKey>>(new Set());
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setCursor((c) => (c + 1 >= n ? (setPlaying(false), c) : c + 1)), 150);
    return () => clearInterval(id);
  }, [playing, n]);

  const ranges = useMemo(() => {
    const r: Partial<Record<LiveKey, [number, number]>> = {};
    for (const k of rec.keys) {
      const v = (rec.data[k] ?? []).filter((x): x is number => x !== null);
      if (v.length) r[k] = [Math.min(...v), Math.max(...v)];
    }
    return r;
  }, [rec]);

  const W = 640;
  const H = 220;
  const x = (i: number) => (i / Math.max(1, n - 1)) * W;
  const tMax = rec.t[n - 1] || 1;

  function exportCsv() {
    const head = ["t_s", ...rec.keys.map((k) => `${k} (${PID_BY_KEY[k].unit})`)].join(",");
    const rows = rec.t.map((t, i) => [t, ...rec.keys.map((k) => rec.data[k]?.[i] ?? "")].join(","));
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `enregistrement-${rec.date.slice(0, 19).replace(/[:T]/g, "-")}.csv`;
    a.click();
  }

  return (
    <Card
      icon="live"
      title="إعادة تشغيل التسجيل"
      fr="Relecture de l'enregistrement"
      actions={
        <div className="row wrap">
          <Btn icon={playing ? "stop" : "live"} ar={playing ? "إيقاف مؤقت" : "تشغيل"} fr={playing ? "Pause" : "Lecture"} onClick={() => (cursor >= n - 1 && setCursor(0), setPlaying(!playing))} />
          <Btn icon="download" ar="CSV" fr="Exporter" onClick={exportCsv} />
          <Btn icon="stop" ar="إغلاق" fr="Fermer" onClick={onClose} />
        </div>
      }
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="merge-chart" preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} className="mc-grid" />
        ))}
        {rec.marks.map((m, i) => {
          const xi = x(nearest(rec.t, m));
          return <line key={i} x1={xi} x2={xi} y1="0" y2={H} className="mc-mark" />;
        })}
        {rec.keys.map((k, ci) => {
          if (hidden.has(k)) return null;
          const r = ranges[k];
          if (!r) return null;
          const span = r[1] - r[0] || 1;
          const pts = (rec.data[k] ?? [])
            .map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${(H - 8 - ((v - r[0]) / span) * (H - 16)).toFixed(1)}`))
            .filter(Boolean)
            .join(" ");
          return <polyline key={k} points={pts} fill="none" stroke={COLORS[ci % COLORS.length]} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />;
        })}
        <line x1={x(cursor)} x2={x(cursor)} y1="0" y2={H} className="mc-cursor" />
      </svg>
      <input type="range" min={0} max={n - 1} value={cursor} onChange={(e) => setCursor(Number(e.target.value))} className="mc-slider" />
      <div className="row wrap" style={{ justifyContent: "space-between" }}>
        <span className="mono">
          t = {rec.t[cursor]?.toFixed(1)} / {tMax.toFixed(0)} s
        </span>
        {rec.marks.length > 0 && (
          <div className="row wrap">
            {rec.marks.map((m, i) => (
              <button key={i} className="chip" onClick={() => setCursor(nearest(rec.t, m))}>
                📍 {m.toFixed(1)} s
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mc-values">
        {rec.keys.map((k, ci) => {
          if (!ranges[k]) return null;
          const def = PID_BY_KEY[k];
          const v = rec.data[k]?.[cursor];
          const r = ranges[k];
          return (
            <button
              key={k}
              className={"mc-val" + (hidden.has(k) ? " off" : "")}
              onClick={() =>
                setHidden((h) => {
                  const s = new Set(h);
                  if (s.has(k)) s.delete(k);
                  else s.add(k);
                  return s;
                })
              }
            >
              <i style={{ background: COLORS[ci % COLORS.length] }} />
              <span className="mc-name">{def.name}</span>
              <b dir="ltr">
                {v == null ? "—" : formatVal(v)} <small>{def.unit}</small>
              </b>
              {r && (
                <small className="muted" dir="ltr">
                  {formatVal(r[0])}–{formatVal(r[1])}
                </small>
              )}
            </button>
          );
        })}
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>
        <Ico name="list" size={14} /> <Bi ar="كل منحنى مرسوم على مداه الخاص (من أصغر إلى أكبر قيمة). اضغط على قيمة لإخفائها أو إظهارها." fr="Chaque courbe est à sa propre échelle. Touchez une valeur pour la masquer / l'afficher." />
      </p>
    </Card>
  );
}

function nearest(t: number[], v: number) {
  let best = 0;
  for (let i = 0; i < t.length; i++) if (Math.abs(t[i] - v) < Math.abs(t[best] - v)) best = i;
  return best;
}

function formatVal(v: number) {
  return Math.abs(v) >= 100 ? Math.round(v).toString() : v.toFixed(Math.abs(v) < 10 ? 2 : 1);
}

function Spark({ data, min, max }: { data: number[]; min?: number; max?: number }) {
  if (data.length < 2) return <svg className="spark" viewBox="0 0 100 30" />;
  const lo = Math.min(min ?? Infinity, ...data);
  const hi = Math.max(max ?? -Infinity, ...data);
  const range = hi - lo || 1;
  const pts = data.map((v, i) => `${(i / (MAX_POINTS - 1)) * 100},${28 - ((v - lo) / range) * 26}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
