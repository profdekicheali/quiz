import { useState } from "react";
import { Bi, Btn, Card } from "./kit";
import { manualReport, parseManualCodes, type ManualValues } from "../manual";
import type { SavedReport } from "../storage";
import { getPref, setPref } from "../storage";

interface Props {
  fuel: "gasoline" | "diesel";
  displacementL: number;
  label: string;
  symptoms: string[];
  onDone: (r: SavedReport) => void;
}

type Field = { k: keyof ManualValues; ar: string; fr: string; ph: string; diesel?: boolean; gas?: boolean };
const FIELDS: Field[] = [
  { k: "trimIdle", ar: "تصحيح الوقود في الرالنتي (STFT+LTFT %)", fr: "Correction richesse ralenti (%)", ph: "+18", gas: true },
  { k: "trimHigh", ar: "تصحيح الوقود في 2500 دورة (%)", fr: "Correction richesse 2500 tr/min (%)", ph: "+3", gas: true },
  { k: "railCmd", ar: "ضغط الرامبة المطلوب (bar)", fr: "Pression rail demandée (bar)", ph: "320", diesel: true },
  { k: "railAct", ar: "ضغط الرامبة الفعلي (bar)", fr: "Pression rail réelle (bar)", ph: "240", diesel: true },
  { k: "boostCmd", ar: "التيربو المطلوب في 2500 (kPa)", fr: "Suralimentation demandée (kPa)", ph: "200", diesel: true },
  { k: "boostAct", ar: "التيربو الفعلي في 2500 (kPa)", fr: "Suralimentation réelle (kPa)", ph: "150", diesel: true },
  { k: "coolantMax", ar: "أعلى حرارة للمحرك (°C)", fr: "Température moteur max (°C)", ph: "92" },
  { k: "idleRpm", ar: "دورات الرالنتي", fr: "Régime de ralenti (tr/min)", ph: "800" },
  { k: "voltsOff", ar: "البطارية والمحرك مطفأ (V)", fr: "Batterie moteur arrêté (V)", ph: "12.5" },
  { k: "voltsRunning", ar: "الشحن والمحرك يعمل (V)", fr: "Charge moteur tournant (V)", ph: "14.1" },
];

export function ManualEntry({ fuel, displacementL, label, symptoms, onDone }: Props) {
  const [codes, setCodes] = useState(() => getPref("manual.codes", ""));
  const [vin, setVin] = useState("");
  const [km, setKm] = useState("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const parsed = parseManualCodes(codes);
  const count = parsed.stored.length + parsed.pending.length + parsed.modules.length;

  const run = () => {
    const values: ManualValues = {};
    for (const f of FIELDS) {
      const n = parseFloat((vals[f.k] ?? "").replace(",", ".").replace("+", ""));
      if (Number.isFinite(n)) values[f.k] = n;
    }
    const rep = manualReport({
      label,
      vin,
      fuel,
      displacementL,
      odometerKm: parseInt(km) || undefined,
      codesText: codes,
      values,
      symptoms,
    });
    setPref("manual.codes", "");
    setCodes("");
    onDone(rep);
  };

  const fields = FIELDS.filter((f) => (fuel === "diesel" ? !f.gas : !f.diesel));
  return (
    <Card icon="edit" title="إدخال الأكواد يدويًا" fr="Saisie manuelle des codes" className="span2">
      <p className="muted">
        <Bi
          ar="اقرأ الأكواد بجهاز Launch أو Autel واكتبها هنا. البرنامج يحلّلها ويحدّد السبب الأرجح ويُخرج التقرير بدون قارئ."
          fr="Lisez les codes avec Launch/Autel et saisissez-les ici : analyse complète sans interface."
        />
      </p>
      <label className="field">
        <Bi ar="الأكواد (كود في كل سطر، ويمكن كتابة العقل قبله)" fr="Codes (un par ligne, module facultatif)" />
        <textarea
          dir="ltr"
          rows={5}
          value={codes}
          onChange={(e) => {
            setCodes(e.target.value);
            setPref("manual.codes", e.target.value);
          }}
          placeholder={"P0171\nP0300 pending\nABS: C0040\nAirbag: B0001"}
        />
      </label>
      {count > 0 && (
        <div className="chips" style={{ marginTop: 8 }} dir="ltr">
          {parsed.stored.map((c) => (
            <span key={"s" + c} className="chip sel">{c}</span>
          ))}
          {parsed.pending.map((c) => (
            <span key={"p" + c} className="chip">{c} ⏳</span>
          ))}
          {parsed.modules.map((m) => (
            <span key={m.ecu + m.code} className="chip">
              {m.ecu}: {m.code}
            </span>
          ))}
        </div>
      )}
      <div className="row wrap" style={{ marginTop: 10 }}>
        <label className="field">
          <Bi ar="رقم الهيكل (اختياري)" fr="VIN (facultatif)" />
          <input dir="ltr" value={vin} onChange={(e) => setVin(e.target.value)} maxLength={17} placeholder="VF1..." />
        </label>
        <label className="field">
          <Bi ar="العدّاد (كم)" fr="Kilométrage affiché" />
          <input type="number" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
        </label>
      </div>
      <details style={{ marginTop: 10 }}>
        <summary>
          <Bi ar="قيم مباشرة من الجهاز (اختياري، تزيد الدقة)" fr="Valeurs en direct (facultatif, plus de précision)" />
        </summary>
        <div className="manual-grid">
          {fields.map((f) => (
            <label key={f.k} className="field">
              <Bi ar={f.ar} fr={f.fr} />
              <input
                dir="ltr"
                inputMode="decimal"
                value={vals[f.k] ?? ""}
                placeholder={f.ph}
                onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </details>
      <div className="row wrap" style={{ marginTop: 12 }}>
        <Btn icon="ai" kind="primary" big ar="حلّل وأخرج التقرير" fr="Analyser et créer le rapport" disabled={count === 0 && symptoms.length === 0} onClick={run} />
      </div>
    </Card>
  );
}
