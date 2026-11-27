import { useEffect, useRef, useState } from "react";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { PID_BY_KEY, PIDS, type LiveKey } from "../obd/pids";

const DEFAULT: LiveKey[] = ["rpm", "coolant", "stft1", "ltft1", "maf", "o2b1s1", "o2b1s2", "moduleVoltage"];
const MAX_POINTS = 120;

export function LiveView({ elm, sim }: { elm: Elm327 | null; sim: SimulatorTransport | null }) {
  const [keys, setKeys] = useState<LiveKey[]>(DEFAULT);
  const [running, setRunning] = useState(false);
  const [series, setSeries] = useState<Partial<Record<LiveKey, number[]>>>({});
  const [hz, setHz] = useState(0);
  const runRef = useRef(false);

  useEffect(() => () => void (runRef.current = false), []);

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
    runRef.current = false;
    setRunning(false);
  }

  const toggle = (k: LiveKey) => setKeys((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));

  if (!elm) return <main className="card">اتصل بالقارئ أولًا من تبويب «الفحص».</main>;

  return (
    <main>
      <section className="card">
        <div className="row wrap">
          {!running ? (
            <button className="primary" onClick={start} disabled={!keys.length}>
              بدء القراءة
            </button>
          ) : (
            <button onClick={stop}>إيقاف</button>
          )}
          {running && <span className="muted">{hz} قراءة/ث — اختر قيمًا أقل لسرعة أعلى</span>}
          {sim && (
            <label className="inline">
              المحاكي:
              <select defaultValue={sim.phase} onChange={(e) => (sim.phase = e.target.value as typeof sim.phase)}>
                <option value="idle">خمول</option>
                <option value="high">2500 دورة</option>
              </select>
            </label>
          )}
        </div>
        <div className="chips small">
          {PIDS.filter((p) => elm.isSupported(p.pid)).map((p) => (
            <button key={p.key} disabled={running} className={"chip " + (keys.includes(p.key) ? "sel" : "")} onClick={() => toggle(p.key)}>
              {p.name}
            </button>
          ))}
        </div>
      </section>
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
    </main>
  );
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
