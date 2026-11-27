import { useState } from "react";
import type { FullScan } from "../analysis/fullScan";
import type { MileageVerdict } from "../analysis/mileage";
import type { FactoryFinding } from "../analysis/factory";
import type { Diagnosis } from "../agent/agent";
import type { SavedReport } from "../storage";
import { CAUSES } from "../kb/causes";
import { workshop } from "../workshop";

const hex = (n: number) => n.toString(16).toUpperCase();
const km = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("ar") + " كم");

export function ModulesSection({ full }: { full: FullScan }) {
  const withCodes = full.ecus.filter((e) => e.dtcs.length).length;
  return (
    <section className="card wide">
      <h2>
        كل عقول السيارة ({full.ecus.length}) — {withCodes ? `${withCodes} فيها أعطال` : "لا أعطال"}
      </h2>
      <p className="muted">
        {full.make}
        {full.year ? ` · ${full.year}` : ""} · مدة المسح {Math.round(full.durationMs / 1000)} ث
      </p>
      <div className="table-wrap">
        <table className="modules">
          <thead>
            <tr>
              <th>العقل</th>
              <th>العنوان</th>
              <th>رقم القطعة / البرنامج</th>
              <th>رقم الهيكل</th>
              <th>الأعطال</th>
            </tr>
          </thead>
          <tbody>
            {full.ecus.map((e) => {
              const vinOk = !e.vin || !full.vin || e.vin === full.vin;
              return (
                <tr key={e.addr.req} className={e.dtcs.length ? "has-dtc" : ""}>
                  <td>
                    <b>{e.name}</b>
                  </td>
                  <td dir="ltr" className="mono">
                    {hex(e.addr.req)}→{hex(e.addr.res)}
                  </td>
                  <td dir="ltr" className="mono">
                    {e.partNumber ?? "—"}
                    <br />
                    <small>{e.swVersion ?? ""}</small>
                  </td>
                  <td>{e.vin ? <span className={vinOk ? "ok-t" : "bad-t"}>{vinOk ? "✓ مطابق" : "✕ مختلف"}</span> : "—"}</td>
                  <td>
                    {e.dtcs.length === 0
                      ? "—"
                      : e.dtcs.map((d) => (
                          <div key={d.code + d.ftb}>
                            <span className="mono">{d.code}</span> {d.desc}
                            {d.ftbText && <small className="muted"> ({d.ftbText})</small>}
                            {!d.confirmed && <span className="tag">متقطع</span>}
                          </div>
                        ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function MileageSection({ m }: { m: MileageVerdict }) {
  const cls = { consistent: "ok", suspicious: "warn", rolled_back: "bad", insufficient: "info" }[m.status];
  return (
    <section className={"card mileage " + cls}>
      <h2>الكيلومتراج الحقيقي: {m.title}</h2>
      <div className="km-row">
        <div>
          <small>المعروض</small>
          <b>{km(m.displayedKm)}</b>
        </div>
        <div>
          <small>الحقيقي التقديري</small>
          <b>{km(m.estimatedRealKm)}</b>
        </div>
      </div>
      <ul className="plain">
        {m.reasons.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
      {m.readings.length > 0 && (
        <table className="dtcs">
          <tbody>
            {m.readings.map((r, i) => (
              <tr key={i}>
                <td>{r.source}</td>
                <td className="mono">{km(r.km)}</td>
                <td>{r.note && <small className="muted">{r.note}</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function FactorySection({ f }: { f: FactoryFinding[] }) {
  return (
    <section className="card">
      <h2>حالة المصنع مقابل الحالة الحالية</h2>
      <ul className="findings">
        {f.map((x, i) => (
          <li key={i} className={x.status}>
            <b>{x.title}</b>
            <span>{x.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AgentDiagnosisSection({ d }: { d: Diagnosis }) {
  return (
    <section className="card wide agent-diag">
      <h2>
        تشخيص المهندس الذكي: {d.title} <span className="tag">{Math.round(d.confidence * 100)}%</span>
      </h2>
      <p>{d.explanation}</p>
      <ol>
        {d.repair_steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {d.parts?.length ? <p className="muted">القطع: {d.parts.join("، ")}</p> : null}
    </section>
  );
}

/** After the repair: the mechanic records what really fixed it. This is what the system learns from. */
export function ConfirmRepair({ report }: { report: SavedReport }) {
  const existing = workshop.cases().find((c) => c.id === report.id);
  const [cause, setCause] = useState(existing?.confirmedCause ?? report.agentDiagnosis?.cause_id ?? report.result.causes[0]?.id ?? "");
  const [note, setNote] = useState(existing?.confirmedNote ?? "");
  const [saved, setSaved] = useState(!!existing?.confirmedCause);
  const suggested = report.result.causes.map((c) => c.id);
  const others = Object.values(CAUSES)
    .filter((c) => !suggested.includes(c.id))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return (
    <section className="card wide noprint">
      <h2>بعد الإصلاح: ما الذي أصلح العطل فعلًا؟</h2>
      <p className="muted">كل تأكيد يجعل التحليل أدق للسيارات القادمة بنفس الأعطال.</p>
      <div className="row wrap">
        <label>
          السبب الحقيقي
          <select value={cause} onChange={(e) => (setCause(e.target.value), setSaved(false))}>
            <optgroup label="الأسباب المقترحة">
              {suggested.map((id) => (
                <option key={id} value={id}>
                  {CAUSES[id].name}
                </option>
              ))}
            </optgroup>
            <optgroup label="أسباب أخرى">
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          ملاحظة (القطعة، المكان…)
          <input value={note} onChange={(e) => (setNote(e.target.value), setSaved(false))} placeholder="مثال: خرطوم فاكيوم تحت المشعب مشقوق" />
        </label>
      </div>
      <button
        className="primary"
        disabled={!cause}
        onClick={() => {
          workshop.confirm(report.id, cause, note);
          setSaved(true);
        }}
      >
        {saved ? "✓ تم الحفظ في سجل الورشة" : "تأكيد الإصلاح"}
      </button>
    </section>
  );
}
