import { useState } from "react";
import type { SavedReport } from "../storage";
import { SEVERITY_NAMES } from "../kb/dtcs";
import { ModulesSection, MileageSection, FactorySection, AgentDiagnosisSection, ConfirmRepair } from "./ReportExtra";

const KIND = { stored: "مؤكد", pending: "معلّق", permanent: "دائم" } as const;
const VERDICT = { safe: "آمنة للقيادة", caution: "قيادة بحذر", stop: "توقف فورًا" } as const;
const SRC = { dtc: "كود", live: "بيانات حية", freeze: "لقطة تجميد", symptom: "عَرَض", pattern: "ترابط", workshop: "سجل الورشة" } as const;

export function Report({ report }: { report: SavedReport }) {
  const { scan, result: r } = report;
  const [open, setOpen] = useState<string | null>(r.causes[0]?.id ?? null);

  function exportJson() {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `obd-report-${scan.date.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <main className="report">
      <section className={"verdict " + r.verdict.level}>
        <Gauge value={r.healthScore} />
        <div>
          <h2>{VERDICT[r.verdict.level]}</h2>
          <p>{r.verdict.text}</p>
          <small className="muted">
            {scan.vehicle.label ? scan.vehicle.label + " · " : ""}
            {scan.vehicle.vin ? "VIN " + scan.vehicle.vin + " · " : ""}
            {new Date(scan.date).toLocaleString("ar")}
          </small>
        </div>
      </section>

      <section className="card">
        <h2>الخلاصة</h2>
        <p className="summary">{r.summary}</p>
        <div className="row wrap noprint">
          <button onClick={() => window.print()}>طباعة / PDF</button>
          <button onClick={exportJson}>تصدير JSON</button>
        </div>
      </section>

      <section className="card">
        <h2>صحة الأنظمة</h2>
        <div className="systems">
          {r.systemScores.map((s) => (
            <div key={s.system} className="sys">
              <span>{s.name}</span>
              <div className="bar">
                <div className={"s" + Math.min(3, Math.floor(s.score / 25))} style={{ width: s.score + "%" }} />
              </div>
              <b>{s.score}</b>
            </div>
          ))}
        </div>
      </section>

      {report.agentDiagnosis && <AgentDiagnosisSection d={report.agentDiagnosis} />}
      {report.mileage && <MileageSection m={report.mileage} />}
      {report.factory && <FactorySection f={report.factory} />}

      {r.causes.length > 0 && (
        <section className="card wide">
          <h2>الأسباب الجذرية المرجحة</h2>
          <p className="muted">مرتبة حسب الاحتمال المحسوب من كل الأدلة مجتمعة، وليس من الكود وحده.</p>
          {r.causes.map((c, i) => (
            <div key={c.id} className={"cause " + (open === c.id ? "open" : "")}>
              <button className="cause-head" onClick={() => setOpen(open === c.id ? null : c.id)}>
                <span className="rank">{i + 1}</span>
                <span className="cname">{c.name}</span>
                <span className="prob">
                  <span style={{ width: Math.round(c.probability * 100) + "%" }} />
                </span>
                <b>{Math.round(c.probability * 100)}%</b>
              </button>
              {open === c.id && (
                <div className="cause-body">
                  <div className="meta">
                    <span>التكلفة التقديرية: ${c.cost[0]}–${c.cost[1]}</span>
                    <span>الصعوبة: {c.difficulty}</span>
                    <span>{c.diy ? "يمكن إصلاحه بنفسك" : "يُنصح بورشة"}</span>
                  </div>
                  <h4>لماذا؟</h4>
                  <ul className="evidence">
                    {c.evidence.map((e, j) => (
                      <li key={j} className={e.lr > 1 ? "pro" : "con"}>
                        <span className="tag">{SRC[e.source]}</span> {e.text} <small>×{e.lr.toFixed(1)}</small>
                      </li>
                    ))}
                  </ul>
                  <h4>خطة الاختبار (بالترتيب)</h4>
                  <ol>
                    {c.tests.map((t, j) => (
                      <li key={j}>{t}</li>
                    ))}
                  </ol>
                  <p className="muted">القطع المحتملة: {c.parts.join("، ")}</p>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {r.chains.length > 0 && (
        <section className="card wide">
          <h2>ترابط الأعطال (ما هو السبب وما هو النتيجة)</h2>
          {r.chains.map((ch, i) => (
            <div key={i} className="chain">
              <div className="chain-row">
                <span className="pill primary">{ch.primary}</span>
                <span className="arrow">←يسبب</span>
                {ch.secondary.map((s) => (
                  <span key={s} className="pill">
                    {s}
                  </span>
                ))}
              </div>
              <p>{ch.explanation}</p>
            </div>
          ))}
        </section>
      )}

      <section className="card wide">
        <h2>كل أكواد الأعطال ({r.dtcs.length})</h2>
        {r.dtcs.length === 0 && <p className="muted">لا توجد أكواد.</p>}
        <table className="dtcs">
          <tbody>
            {r.dtcs.map((d) => (
              <tr key={d.code}>
                <td dir="ltr" className="code">
                  {d.code}
                </td>
                <td>
                  {d.ecu && <span className="tag">{d.ecu}</span>} {d.desc}
                  {d.drive && <div className="drive">⚠ {d.drive}</div>}
                </td>
                <td>
                  <span className="tag">{KIND[d.kind]}</span>
                </td>
                <td>
                  <span className={"sev " + d.severity}>{SEVERITY_NAMES[d.severity]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {report.full && <ModulesSection full={report.full} />}

      <section className="card wide">
        <h2>ملاحظات البيانات الحية والإنذارات المبكرة</h2>
        <ul className="findings">
          {r.findings.map((f, i) => (
            <li key={i} className={f.status}>
              <b>
                {f.early && <span className="tag early">إنذار مبكر</span>} {f.title.replace("إنذار مبكر: ", "")}
              </b>
              <span>{f.detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <ConfirmRepair report={report} />
    </main>
  );
}

function Gauge({ value }: { value: number }) {
  const angle = (value / 100) * 180;
  const rad = (Math.PI * (180 - angle)) / 180;
  const x = 60 + 48 * Math.cos(rad);
  const y = 60 - 48 * Math.sin(rad);
  const color = value >= 85 ? "var(--ok)" : value >= 60 ? "var(--warn)" : "var(--bad)";
  return (
    <svg viewBox="0 0 120 72" className="gauge" role="img" aria-label={`صحة السيارة ${value}`}>
      <path d="M12 60 A48 48 0 0 1 108 60" fill="none" stroke="var(--line)" strokeWidth="10" strokeLinecap="round" />
      <path d={`M12 60 A48 48 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" />
      <text x="60" y="58" textAnchor="middle" fontSize="24" fontWeight="700" fill="currentColor">
        {value}
      </text>
      <text x="60" y="70" textAnchor="middle" fontSize="8" fill="var(--muted)">
        من 100
      </text>
    </svg>
  );
}
