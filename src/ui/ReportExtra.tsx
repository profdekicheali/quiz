import { useState } from "react";
import type { FullScan } from "../analysis/fullScan";
import type { MileageVerdict } from "../analysis/mileage";
import type { FactoryFinding } from "../analysis/factory";
import type { Diagnosis } from "../agent/agent";
import type { SavedReport } from "../storage";
import { CAUSES } from "../kb/causes";
import { CAUSE_FR, dtcFr, titleFr } from "../i18n/fr";
import { workshop } from "../workshop";
import { Bi, Btn, Card, Ico } from "./kit";

const hex = (n: number) => n.toString(16).toUpperCase();
const km = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("fr-FR") + " km");

export function ModulesSection({ full }: { full: FullScan }) {
  const withCodes = full.ecus.filter((e) => e.dtcs.length).length;
  return (
    <Card icon="chip" title={`كل عقول السيارة (${full.ecus.length})`} fr={`Tous les calculateurs (${full.ecus.length}) — ${withCodes ? withCodes + " en défaut" : "aucun défaut"}`}>
      <p className="muted" style={{ marginTop: 0 }}>
        {full.make}
        {full.year ? ` · ${full.year}` : ""} · {Math.round(full.durationMs / 1000)} s
      </p>
      <div className="table-wrap">
        <table className="modules">
          <thead>
            <tr>
              <th><Bi ar="العقل" fr="Calculateur" /></th>
              <th><Bi ar="العنوان" fr="Adresse" /></th>
              <th><Bi ar="رقم القطعة / البرنامج" fr="Référence / logiciel" /></th>
              <th><Bi ar="رقم الهيكل" fr="VIN" /></th>
              <th><Bi ar="الأعطال" fr="Défauts" /></th>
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
                    {e.partNumber ?? "—"} <small className="muted">{e.swVersion ?? ""}</small>
                  </td>
                  <td>{e.vin ? <span className={vinOk ? "ok-t" : "bad-t"}>{vinOk ? "✓ مطابق · OK" : "✕ مختلف · Différent"}</span> : "—"}</td>
                  <td>
                    {e.dtcs.length === 0
                      ? <span className="ok-t">✓</span>
                      : e.dtcs.map((d) => (
                          <div key={d.code + d.ftb} style={{ marginBottom: 4 }}>
                            <span className="mono"><b>{d.code}</b></span> <Bi ar={d.desc} fr={dtcFr(d.code)} />
                            {d.ftbText && <small className="muted"> ({d.ftbText})</small>}
                            {!d.confirmed && <span className="tag warn">متقطع · Intermittent</span>}
                            {d.snapshot?.map((sn, k) => (
                              <div key={k} className="snap">
                                <span className="snap-h">لقطة التجميد · Freeze frame</span>
                                {sn.values.map((v) => (
                                  <span key={v.did} className={"snap-v" + (v.odometer ? " odo" : "")}>
                                    {v.name} <small>{v.fr}</small> <b dir="ltr">{v.value.toLocaleString("fr-FR")} {v.unit}</b>
                                  </span>
                                ))}
                                {sn.rawRest && <span className="snap-v mono" dir="ltr">{sn.rawRest}</span>}
                              </div>
                            ))}
                          </div>
                        ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function MileageSection({ m }: { m: MileageVerdict }) {
  const cls = { consistent: "ok", suspicious: "warn", rolled_back: "bad", insufficient: "info" }[m.status];
  return (
    <Card icon="odometer" title="الكيلومتراج الحقيقي" className={"mileage " + cls}>
      <span className={"tag " + cls} style={{ marginBottom: 10 }}>
        {m.title} · {titleFr(m.title)}
      </span>
      <div className="km-row" style={{ marginTop: 10 }}>
        <div>
          <small><Bi ar="المعروض في العداد" fr="Affiché au compteur" /></small>
          <b>{km(m.displayedKm)}</b>
        </div>
        <div>
          <small><Bi ar="الحقيقي التقديري" fr="Réel estimé" /></small>
          <b>{km(m.estimatedRealKm)}</b>
        </div>
      </div>
      <ul className="plain">
        {m.reasons.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
      {m.readings.length > 0 && (
        <table className="small-table">
          <tbody>
            {m.readings.map((r, i) => (
              <tr key={i}>
                <td>{r.source}</td>
                <td className="mono" dir="ltr">{km(r.km)}</td>
                <td>{r.note && <small className="muted">{r.note}</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function FactorySection({ f }: { f: FactoryFinding[] }) {
  return (
    <Card icon="factory" title="حالة المصنع مقابل الحالة الحالية">
      <ul className="findings">
        {f.map((x, i) => (
          <li key={i} className={x.status}>
            <span className="fi">
              <Ico name={x.status === "ok" ? "check" : "alert"} size={16} />
            </span>
            <div>
              <b><Bi ar={x.title} fr={titleFr(x.title)} /></b>
              <span className="det">{x.detail}</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function AgentDiagnosisSection({ d }: { d: Diagnosis }) {
  return (
    <Card icon="ai" title="تشخيص المهندس الذكي" className="agent-diag" actions={<span className="tag ok">{Math.round(d.confidence * 100)}%</span>}>
      <h3 style={{ margin: "0 0 6px" }}>
        <Bi ar={d.title} fr={d.cause_id ? CAUSE_FR[d.cause_id] : undefined} />
      </h3>
      <p>{d.explanation}</p>
      <ol>
        {d.repair_steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {d.parts?.length ? <p className="muted">{d.parts.join("، ")}</p> : null}
    </Card>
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
    <Card icon="check" title="بعد الإصلاح: ما الذي أصلح العطل فعلًا؟" className="noprint">
      <p className="muted" style={{ marginTop: 0 }}>
        <Bi ar="كل تأكيد يجعل التحليل أدق للسيارات القادمة." fr="Chaque confirmation rend l'analyse plus précise pour les prochains véhicules." />
      </p>
      <div className="row wrap">
        <label className="field">
          <Bi ar="السبب الحقيقي" fr="Cause réelle" />
          <select value={cause} onChange={(e) => (setCause(e.target.value), setSaved(false))}>
            <optgroup label="المقترحة · Proposées">
              {suggested.map((id) => (
                <option key={id} value={id}>
                  {CAUSES[id].name} — {CAUSE_FR[id]}
                </option>
              ))}
            </optgroup>
            <optgroup label="أخرى · Autres">
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {CAUSE_FR[c.id]}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="field">
          <Bi ar="ملاحظة (القطعة، المكان…)" fr="Note (pièce, emplacement…)" />
          <input value={note} onChange={(e) => (setNote(e.target.value), setSaved(false))} placeholder="Durite de dépression fissurée…" />
        </label>
      </div>
      <div style={{ marginTop: 12 }}>
        <Btn
          kind={saved ? "default" : "primary"}
          icon="check"
          ar={saved ? "تم الحفظ في سجل الورشة" : "تأكيد الإصلاح"}
          fr={saved ? "Enregistré" : "Confirmer la réparation"}
          disabled={!cause}
          onClick={() => {
            workshop.confirm(report.id, cause, note);
            setSaved(true);
          }}
        />
      </div>
    </Card>
  );
}
