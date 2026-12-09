import { useRef, useState } from "react";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { ConsumptionMeter } from "../analysis/consumption";
import { Bi, Btn, Ico } from "./kit";

type Result = { l100: number; km: number; liters: number; seconds: number };

/** Measure real consumption during a road test (L/100 km). */
export function RoadConsumption({ elm, sim, fuel, expected, onDone }: { elm: Elm327 | null; sim: SimulatorTransport | null; fuel: "gasoline" | "diesel"; expected: number; onDone: (r: Result) => void }) {
  const [running, setRunning] = useState(false);
  const [view, setView] = useState({ inst: null as number | null, instLh: null as number | null, avg: null as number | null, km: 0, secs: 0 });
  const [unsupported, setUnsupported] = useState(false);
  const run = useRef(false);

  async function start() {
    if (!elm) return;
    const meter = new ConsumptionMeter(fuel);
    run.current = true;
    setRunning(true);
    setUnsupported(false);
    if (sim) sim.phase = "drive";
    const t0 = Date.now();
    while (run.current) {
      const v = await elm.readLive(["speed", "fuelRate", "maf", "rpm"]);
      meter.add(Date.now() - t0, v);
      if (meter.supported === false) {
        setUnsupported(true);
        break;
      }
      setView({ inst: meter.instantL100, instLh: meter.instantLh, avg: meter.averageL100, km: meter.km, secs: meter.seconds });
      // the simulator answers instantly: pace it like a real adapter
      if (sim) await new Promise((r) => setTimeout(r, 100));
    }
    if (sim) sim.phase = "idle";
    run.current = false;
    setRunning(false);
    const r = meter.result();
    if (meter.supported && r.km >= 0.2) onDone(r);
  }

  if (!elm) return null;
  return (
    <div className="road-cons">
      <div className="row wrap" style={{ justifyContent: "space-between" }}>
        <b>
          <Ico name="car" size={18} /> <Bi ar="قياس الاستهلاك في تجربة الطريق" fr="Mesure de consommation sur route" />
        </b>
        {!running ? <Btn kind="primary" icon="live" ar="ابدأ القياس" fr="Démarrer" onClick={start} /> : <Btn kind="danger" icon="stop" ar="إنهاء القياس" fr="Terminer" onClick={() => (run.current = false)} />}
      </div>
      {unsupported && (
        <div className="alert bad" style={{ marginTop: 10 }}>
          <Bi ar="هذه السيارة لا تعطي استهلاك الوقود عبر OBD (ديزل بدون قيمة الاستهلاك). استعمل جواب صاحبها." fr="Ce véhicule ne fournit pas le débit de carburant via OBD." />
        </div>
      )}
      {(running || view.km > 0) && !unsupported && (
        <div className="road-grid">
          <div>
            <small><Bi ar="الآن" fr="Instantané" /></small>
            <b dir="ltr">{view.inst !== null ? `${view.inst} L/100` : view.instLh !== null ? `${view.instLh} L/h` : "—"}</b>
          </div>
          <div className={view.avg !== null && view.avg > expected * 1.3 ? "hi" : ""}>
            <small><Bi ar="المتوسط" fr="Moyenne" /></small>
            <b dir="ltr">{view.avg !== null ? `${view.avg} L/100` : "—"}</b>
          </div>
          <div>
            <small><Bi ar="المسافة" fr="Distance" /></small>
            <b dir="ltr">{view.km.toFixed(1)} km</b>
          </div>
          <div>
            <small><Bi ar="المدة" fr="Durée" /></small>
            <b dir="ltr">{Math.floor(view.secs / 60)}:{String(Math.round(view.secs % 60)).padStart(2, "0")}</b>
          </div>
        </div>
      )}
      <p className="muted" style={{ marginBottom: 0 }}>
        <Bi
          ar={`سُق في طريق مختلط (مدينة وطريق) 5 كم على الأقل لنتيجة معبّرة. المتوقع لهذا المحرك حوالي ${expected} ل/100 كم.`}
          fr={`Roulez au moins 5 km en usage mixte. Attendu ≈ ${expected} L/100 km.`}
        />
      </p>
    </div>
  );
}
