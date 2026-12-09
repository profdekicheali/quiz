import { useState } from "react";
import type { SavedReport } from "../storage";
import { SEVERITY_NAMES } from "../kb/dtcs";
import { CAUSE_FR, SYSTEM_FR, dtcFr, titleFr } from "../i18n/fr";
import type { RankedCause } from "../analysis/types";
import { ModulesSection, MileageSection, FactorySection, AgentDiagnosisSection, ConfirmRepair } from "./ReportExtra";
import { Bi, Btn, Card, Ico } from "./kit";
import { LocationMap, PartIcon, partFor } from "./parts";
import { PhotoLocator } from "./PhotoLocator";
import { PrintHeader } from "./PrintHeader";
import { TopologySection } from "./Topology";
import { CoolingTest } from "./CoolingTest";
import { RoadTest } from "./RoadTest";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { ClientCard } from "./ClientCard";
import { saveReport, getClientDraft, setClientDraft, type ClientInfo } from "../storage";

const KIND = { stored: ["مؤكد", "Confirmé"], pending: ["معلّق", "En attente"], permanent: ["دائم", "Permanent"] } as const;
const VERDICT = { safe: ["آمنة للقيادة", "Roulable"], caution: ["قيادة بحذر", "Rouler avec prudence"], stop: ["توقف فورًا", "Arrêt immédiat"] } as const;
const SRC = { dtc: "كود", live: "قيم حية", freeze: "لقطة تجميد", symptom: "عَرَض", pattern: "ترابط", workshop: "سجل الورشة" } as const;
const SEV_FR = { critical: "Critique – arrêt", high: "Élevée", medium: "Moyenne", low: "Faible" } as const;
const DIFF_FR: Record<string, string> = { سهل: "Facile", متوسط: "Moyen", صعب: "Difficile" };
const FIND_ICON = { ok: "check", warn: "alert", bad: "alert", info: "list" } as const;

export function Report({ report, apiKey, onChange, elm, sim }: { report: SavedReport; apiKey: string; onChange: (r: SavedReport) => void; elm?: Elm327 | null; sim?: SimulatorTransport | null }) {
  const { scan, result: r } = report;
  const [client, setClient] = useState<ClientInfo>(report.client ?? getClientDraft());
  const changeClient = (c: ClientInfo) => {
    setClient(c);
    setClientDraft(c);
    const nr = { ...report, client: c };
    saveReport(nr);
    onChange(nr);
  };
  const [open, setOpen] = useState<string | null>(r.causes[0]?.id ?? null);
  const car = [scan.vehicle.label, report.full?.make, report.full?.year].filter(Boolean).join(" ");

  function exportJson() {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `rapport-${scan.date.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const moduleCount = report.full?.ecus.length;
  const mileageBad = report.mileage?.status === "rolled_back";
  const factoryBad = report.factory?.filter((f) => f.status === "bad").length ?? 0;

  return (
    <div>
      <PrintHeader title="تقرير تشخيص" titleFr="Rapport de diagnostic" client={client} car={car} vin={report.full?.vin ?? scan.vehicle.vin} date={scan.date} />
      <section className={"hero " + r.verdict.level}>
        <Gauge value={r.healthScore} />
        <div>
          <h2>
            <Bi ar={VERDICT[r.verdict.level][0]} fr={VERDICT[r.verdict.level][1]} />
          </h2>
          <p>{r.verdict.text}</p>
          <div className="kpis">
            <span className={"kpi " + (r.dtcs.length ? "bad" : "ok")}>
              <b>{r.dtcs.length}</b> <Bi ar="أكواد" fr="défauts" />
            </span>
            {moduleCount !== undefined && (
              <span className="kpi">
                <b>{moduleCount}</b> <Bi ar="عقول" fr="calculateurs" />
              </span>
            )}
            {report.mileage && (
              <span className={"kpi " + (mileageBad ? "bad" : report.mileage.status === "consistent" ? "ok" : "")}>
                <Ico name="odometer" size={16} /> <Bi ar={report.mileage.title} />
              </span>
            )}
            {report.factory && (
              <span className={"kpi " + (factoryBad ? "bad" : "ok")}>
                <Ico name="factory" size={16} /> <Bi ar={factoryBad ? `${factoryBad} مخالفة للمصنع` : "مطابقة للمصنع"} fr={factoryBad ? `${factoryBad} non-conformité(s)` : "Conforme usine"} />
              </span>
            )}
          </div>
          <p className="muted" style={{ margin: "10px 0 0" }}>
            {car && car + " · "}
            {scan.vehicle.vin && <span className="mono">{scan.vehicle.vin} · </span>}
            <span dir="ltr">{new Date(scan.date).toLocaleString("fr-FR")}</span>
          </p>
        </div>
      </section>

      {report.agentDiagnosis && <AgentDiagnosisSection d={report.agentDiagnosis} />}

      {r.causes.length > 0 && (
        <Card icon="tool" title="الأسباب الجذرية المرجحة" className="causes">
          <p className="muted" style={{ marginTop: 0 }}>
            <Bi ar="مرتبة حسب الاحتمال المحسوب من كل الأدلة مجتمعة." fr="Classées selon la probabilité calculée sur l'ensemble des indices." />
          </p>
          {r.causes.map((c, i) => (
            <CauseCard key={c.id} c={c} i={i} open={open === c.id} toggle={() => setOpen(open === c.id ? null : c.id)} apiKey={apiKey} car={car} />
          ))}
        </Card>
      )}

      <div className="grid2">
        <Card
          icon="report"
          title="الخلاصة"
          actions={
            <div className="row noprint">
              <Btn icon="print" ar="طباعة" fr="Imprimer" onClick={() => window.print()} />
              <Btn icon="download" ar="JSON" fr="Export" onClick={exportJson} />
            </div>
          }
        >
          <p className="summary">{r.summary}</p>
        </Card>
        <Card icon="gauge" title="صحة الأنظمة">
          <div className="systems">
            {r.systemScores.map((s) => (
              <div key={s.system} className="sys">
                <Bi ar={s.name} fr={SYSTEM_FR[s.system]} />
                <div className="bar">
                  <div className={"s" + Math.min(3, Math.floor(s.score / 25))} style={{ width: s.score + "%" }} />
                </div>
                <b>{s.score}</b>
              </div>
            ))}
          </div>
        </Card>
        {report.mileage && <MileageSection m={report.mileage} />}
        {report.factory && <FactorySection f={report.factory} />}
      </div>

      {(report.road || elm) && <RoadTest elm={elm ?? null} sim={sim ?? null} report={report} onChange={onChange} />}
      {(report.cooling || elm) && <CoolingTest elm={elm ?? null} sim={sim ?? null} report={report} onChange={onChange} />}

      {r.chains.length > 0 && (
        <Card icon="link" title="ترابط الأعطال" fr="Liens entre les défauts (cause → conséquence)">
          {r.chains.map((ch, i) => (
            <div key={i} className="chain">
              <div className="chain-row">
                <span className="cpill primary">{ch.primary}</span>
                <span className="arrow">← يسبب · provoque</span>
                {ch.secondary.map((s) => (
                  <span key={s} className="cpill">
                    {s}
                  </span>
                ))}
              </div>
              <p>{ch.explanation}</p>
            </div>
          ))}
        </Card>
      )}

      <Card icon="alert" title={`كل أكواد الأعطال (${r.dtcs.length})`} fr={`Tous les codes défaut (${r.dtcs.length})`}>
        {r.dtcs.length === 0 ? (
          <p className="muted">
            <Bi ar="لا توجد أكواد." fr="Aucun code défaut." />
          </p>
        ) : (
          <div className="dtc-list">
            {r.dtcs.map((d) => (
              <div key={(d.ecu ?? "") + d.code} className="dtc">
                <span className="code mono">{d.code}</span>
                <div>
                  <Bi ar={d.desc} fr={dtcFr(d.code)} />
                  {d.drive && <div className="drive">⚠ {d.drive}</div>}
                </div>
                <div className="dtc-tags">
                  {d.ecu && <span className="tag info">{d.ecu}</span>}
                  <span className="tag">
                    {KIND[d.kind][0]} · {KIND[d.kind][1]}
                  </span>
                  <span className={"sev " + d.severity}>
                    {SEVERITY_NAMES[d.severity]} · {SEV_FR[d.severity]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {report.full && <TopologySection full={report.full} />}
      {report.full && <ModulesSection full={report.full} />}

      <Card icon="live" title="ملاحظات البيانات الحية والإنذارات المبكرة">
        <ul className="findings">
          {r.findings.map((f, i) => (
            <li key={i} className={f.status}>
              <span className="fi">
                <Ico name={FIND_ICON[f.status]} size={16} />
              </span>
              <div>
                <b>
                  {f.early && <span className="tag warn">إنذار مبكر · Alerte</span>} <Bi ar={f.title.replace("إنذار مبكر: ", "")} fr={titleFr(f.title)} />
                </b>
                <span className="det">{f.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <div className="noprint">
        <ClientCard client={client} onChange={changeClient} apiKey={apiKey} ecuVin={report.full?.vin ?? scan.vehicle.vin} />
      </div>

      <ConfirmRepair report={report} />
    </div>
  );
}

function CauseCard({ c, i, open, toggle, apiKey, car }: { c: RankedCause; i: number; open: boolean; toggle: () => void; apiKey: string; car: string }) {
  const part = partFor(c.id);
  return (
    <div className={"cause " + (open ? "open" : "")}>
      <button className="cause-head" onClick={toggle}>
        <span className="part-tile">
          <span className="rank">{i + 1}</span>
          {part ? <PartIcon icon={part.icon} size={38} /> : <Ico name="tool" size={28} />}
        </span>
        <span className="cname">
          <Bi ar={c.name} fr={CAUSE_FR[c.id]} />
        </span>
        <span className="prob">
          <span style={{ width: Math.round(c.probability * 100) + "%" }} />
        </span>
        <span className="pct">{Math.round(c.probability * 100)}%</span>
      </button>
      {open && (
        <div className="cause-body">
          <div>
            <div className="meta">
              <span className="tag" dir="ltr">
                {c.cost[0]}–{c.cost[1]} $
              </span>
              <span className="tag">
                {c.difficulty} · {DIFF_FR[c.difficulty]}
              </span>
              <span className={"tag " + (c.diy ? "ok" : "warn")}>{c.diy ? "سهل الإصلاح · Faisable" : "يُنصح بورشة · Atelier"}</span>
            </div>
            <h4>
              <Ico name="list" size={18} /> <Bi ar="خطة الاختبار" fr="Plan de test" />
            </h4>
            <ol>
              {c.tests.map((t, j) => (
                <li key={j}>{t}</li>
              ))}
            </ol>
            <h4 style={{ marginTop: 14 }}>
              <Ico name="check" size={18} /> <Bi ar="لماذا؟" />
            </h4>
            <ul className="evidence">
              {c.evidence.map((e, j) => (
                <li key={j} className={e.lr > 1 ? "pro" : "con"}>
                  <span>
                    <span className="tag">{SRC[e.source]}</span> {e.text} <small>×{e.lr.toFixed(1)}</small>
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted">القطع: {c.parts.join("، ")}</p>
          </div>
          {part && (
            <div className="where-box">
              <h4>
                <Ico name="pin" size={18} /> <Bi ar="أين توجد القطعة؟" />
              </h4>
              <div className="where-head">
                <PartIcon icon={part.icon} size={56} />
                <div>
                  <b>
                    <Bi ar={part.ar} fr={part.fr} />
                  </b>
                  <div className="muted">
                    <Bi ar={part.where} fr={part.whereFr} />
                  </div>
                </div>
              </div>
              <LocationMap zone={part.zone} label={part.where} />
              <p className="muted" style={{ margin: "6px 0 0" }}>
                <Bi ar="المكان تقريبي ويختلف حسب الطراز." fr="Emplacement indicatif, variable selon le modèle." />
              </p>
              <PhotoLocator apiKey={apiKey} part={part} car={car} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Gauge({ value }: { value: number }) {
  const angle = (value / 100) * 180;
  const rad = (Math.PI * (180 - angle)) / 180;
  const x = 60 + 48 * Math.cos(rad);
  const y = 60 - 48 * Math.sin(rad);
  const color = value >= 85 ? "var(--ok)" : value >= 60 ? "var(--warn)" : "var(--bad)";
  return (
    <svg viewBox="0 0 120 74" className="gauge" role="img" aria-label={`صحة السيارة ${value}`}>
      <path d="M12 60 A48 48 0 0 1 108 60" fill="none" stroke="var(--bg-2)" strokeWidth="11" strokeLinecap="round" />
      {value > 0 && <path d={`M12 60 A48 48 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" />}
      <text x="60" y="56" textAnchor="middle" fontSize="26" fontWeight="700" fill="currentColor">
        {value}
      </text>
      <text x="60" y="71" textAnchor="middle" fontSize="8" fill="var(--muted)">
        الصحة · Santé
      </text>
    </svg>
  );
}
