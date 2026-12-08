import { useMemo, useState } from "react";
import type { SavedReport } from "../storage";
import { saveReport } from "../storage";
import { analyzePurchase, CHECKLIST, type CheckValue } from "../analysis/purchase";
import { Bi, Btn, Card, Ico } from "./kit";
import { getPref, setPref, getClientDraft, setClientDraft, type ClientInfo } from "../storage";
import { ClientCard } from "./ClientCard";
import { PrintHeader } from "./PrintHeader";
import { BodyCheck } from "./BodyDiagram";
import type { BodyMap } from "../analysis/body";

const km = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("fr-FR") + " km");
const kmAr = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("fr-FR") + " كم");
const VALS: [CheckValue, string, string][] = [
  ["good", "جيد", "Bon"],
  ["fair", "متوسط", "Moyen"],
  ["bad", "سيئ", "Mauvais"],
];

function loadDraft(): BodyMap {
  try {
    return JSON.parse(getPref("bodyDraft", "{}"));
  } catch {
    return {};
  }
}

export function PurchaseView({ report, canRun, busy, onRun, onChange, apiKey }: { report: SavedReport | null; canRun: boolean; busy: boolean; onRun: () => void; onChange: (r: SavedReport) => void; apiKey: string }) {
  const [checklist, setChecklist] = useState<Record<string, CheckValue>>(report?.purchase?.checklist ?? {});
  const [notes, setNotes] = useState(report?.purchase?.notes ?? "");
  const [body, setBody] = useState<BodyMap>(report?.purchase?.body ?? loadDraft());
  const [client, setClient] = useState<ClientInfo>(report?.client ?? getClientDraft());
  const p = useMemo(() => (report ? analyzePurchase(report, { checklist, notes, body, cgVin: client.cgVin }) : null), [report, checklist, notes, body, client.cgVin]);
  const changeClient = (c: ClientInfo) => {
    setClient(c);
    setClientDraft(c);
    if (report) {
      const r = { ...report, client: c, purchase: { checklist, notes, body } };
      saveReport(r);
      onChange(r);
    }
  };
  const changeBody = (m: BodyMap) => {
    setBody(m);
    setPref("bodyDraft", JSON.stringify(m));
    if (report) {
      const r = { ...report, client, purchase: { checklist, notes, body: m } };
      saveReport(r);
      onChange(r);
    }
  };

  const persist = (cl: Record<string, CheckValue>, n: string) => {
    if (!report) return;
    const r = { ...report, client, purchase: { checklist: cl, notes: n, body } };
    saveReport(r);
    onChange(r);
  };

  if (!report || !p)
    return (
      <div>
        <Card icon="deal" title="فحص البيع والشراء" fr="Contrôle avant achat / vente">
          <p style={{ marginTop: 0 }}>
            <Bi
              ar="تقرير كامل قبل شراء أو بيع سيارة: الحالة العامة، الكيلومتراج الحقيقي، العمر الباقي للمحرك تقديريًا، ونسبة النصح بالشراء."
              fr="Rapport complet avant achat ou vente : état général, kilométrage réel, durée de vie moteur estimée et recommandation d'achat."
            />
          </p>
          <Btn icon="scan" kind="primary" big ar="ابدأ فحص ما قبل الشراء" fr="Lancer le contrôle avant achat" disabled={!canRun || busy} onClick={onRun} />
          {!canRun && (
            <p className="muted">
              <Bi ar="اتصل بالسيارة أولًا من تبويب «الفحص». يمكنك ملء حالة الهيكل الآن دون اتصال." fr="Connectez d'abord le véhicule. La carrosserie peut être remplie sans connexion." />
            </p>
          )}
        </Card>
        <ClientCard client={client} onChange={changeClient} apiKey={apiKey} />
        <BodyCheck map={body} onChange={changeBody} apiKey={apiKey} />
      </div>
    );

  const car = [report.scan.vehicle.label, report.full?.make, p.year].filter(Boolean).join(" ");
  const lvl = p.verdict.level;
  const life = p.engineLife;

  return (
    <div className="purchase">
      <PrintHeader title="تقرير فحص قبل الشراء" titleFr="Rapport de contrôle avant achat" client={client} car={car} vin={report.full?.vin ?? report.scan.vehicle.vin} date={report.scan.date} />
      <section className={"hero buy-" + lvl}>
        <Ring value={p.recommendation} level={lvl} />
        <div>
          <span className="tag">
            <Ico name="deal" size={14} /> <Bi ar="تقرير فحص قبل الشراء" fr="Rapport de contrôle avant achat" />
          </span>
          <h2 style={{ marginTop: 8 }}>
            <Bi ar={p.verdict.ar} fr={p.verdict.fr} />
          </h2>
          <p className="muted" style={{ margin: "6px 0" }}>
            {car}
            {report.scan.vehicle.vin && <span className="mono"> · {report.scan.vehicle.vin}</span>} · {new Date(report.scan.date).toLocaleDateString("fr-FR")}
          </p>
          <div className="kpis">
            <span className={"kpi " + (p.mileageTrust.level === "bad" ? "bad" : p.mileageTrust.level === "ok" ? "ok" : "")}>
              <Ico name="odometer" size={16} /> <b>{km(p.realKm)}</b> <Bi ar="حقيقي" fr={p.mileageTrust.fr} />
            </span>
            <span className="kpi">
              <Ico name="gauge" size={16} /> <b>{report.result.healthScore}</b> <Bi ar="الصحة" fr="Santé" />
            </span>
            {p.year && (
              <span className="kpi">
                <Ico name="car" size={16} /> <b>{p.year}</b> <Bi ar={`${Math.round(p.ageYears ?? 0)} سنة`} fr={`${Math.round(p.ageYears ?? 0)} ans`} />
              </span>
            )}
            {p.kmPerYear && (
              <span className="kpi">
                <b>{p.kmPerYear.toLocaleString("fr-FR")}</b> <Bi ar="كم/سنة" fr="km/an" />
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="grid2">
        <Card icon="odometer" title="الكيلومتراج" fr="Kilométrage">
          <div className="km-row">
            <div>
              <small><Bi ar="المعروض في العداد" fr="Affiché" /></small>
              <b>{km(p.displayedKm)}</b>
            </div>
            <div className={p.mileageTrust.level === "bad" ? "bad-box" : ""}>
              <small><Bi ar="الحقيقي التقديري" fr="Réel estimé" /></small>
              <b>{km(p.realKm)}</b>
            </div>
          </div>
          <span className={"tag " + ({ ok: "ok", warn: "warn", bad: "bad", unknown: "info" } as const)[p.mileageTrust.level]}>
            {p.mileageTrust.ar} · {p.mileageTrust.fr}
          </span>
        </Card>

        <Card icon="gauge" title="العمر الباقي للمحرك (تقديري)" fr="Durée de vie restante du moteur (estimation)">
          <div className="life-bar">
            <div style={{ width: (life.usedPct ?? 0) + "%" }} />
          </div>
          <div className="row wrap" style={{ justifyContent: "space-between", marginTop: 6 }}>
            <span>
              <Bi ar={`مستهلك ${life.usedPct ?? "—"}%`} fr={`Utilisé ${life.usedPct ?? "—"} %`} />
            </span>
            <b>
              <Bi ar={`باقي حوالي ${kmAr(life.remainingKm)}`} fr={`Reste ≈ ${km(life.remainingKm)}`} />
            </b>
          </div>
          <p className="muted">
            <Bi
              ar={`عمر مرجعي ${kmAr(life.baseKm)} لهذا النوع من المحركات مع صيانة عادية، معدّل حسب الحالة إلى ${kmAr(life.expectedKm)}.`}
              fr={`Référence ${km(life.baseKm)} pour ce type de moteur, ajustée à ${km(life.expectedKm)} selon l'état.`}
            />
          </p>
          {life.factors.length > 0 && (
            <ul className="plain">
              {life.factors.map((f, i) => (
                <li key={i}>
                  <Bi ar={`${f.ar} (×${f.k.toFixed(2)})`} fr={f.fr} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <BodyCheck map={body} onChange={changeBody} apiKey={apiKey} />

      <div className="noprint">
        <ClientCard client={client} onChange={changeClient} apiKey={apiKey} ecuVin={report.full?.vin ?? report.scan.vehicle.vin} />
      </div>

      <Card icon="list" title="تقييم الأقسام" fr="Évaluation par partie">
        <div className="systems">
          {p.scores.map((s) => (
            <div key={s.id} className="sys">
              <Bi ar={s.ar} fr={s.fr} />
              <div className="bar">
                <div className={"s" + Math.min(3, Math.floor(s.score / 25))} style={{ width: s.score + "%" }} />
              </div>
              <b>{s.score}</b>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid2">
        <Card icon="check" title="النقاط الإيجابية" fr="Points positifs">
          {p.positives.length ? (
            <ul className="pn pos">{p.positives.map((x, i) => <li key={i}><Bi ar={x.ar} fr={x.fr} /></li>)}</ul>
          ) : (
            <p className="muted">—</p>
          )}
        </Card>
        <Card icon="alert" title="النقاط السلبية" fr="Points négatifs">
          {p.negatives.length ? (
            <ul className="pn neg">{p.negatives.map((x, i) => <li key={i}><Bi ar={x.ar} fr={x.fr} /></li>)}</ul>
          ) : (
            <p className="muted"><Bi ar="لا توجد نقاط سلبية مهمة." fr="Aucun point négatif important." /></p>
          )}
        </Card>
      </div>

      {p.repairs.length > 0 && (
        <Card icon="tool" title="إصلاحات مطلوبة" fr="Réparations à prévoir">
          <ul className="plain">
            {p.repairs.map((r, i) => (
              <li key={i}>
                <Bi ar={`${r.ar} — $${r.cost[0]}–$${r.cost[1]}`} fr={r.fr} />
              </li>
            ))}
          </ul>
          <div className="alert info">
            <Ico name="deal" />
            <Bi
              ar={`للتفاوض: اطلب تخفيضًا يعادل تكلفة الإصلاح التقديرية ($${p.repairTotal[0]}–$${p.repairTotal[1]}، قطع + يد عاملة، أسعار تقريبية).`}
              fr={`Négociation : demandez une remise équivalente au coût estimé des réparations ($${p.repairTotal[0]}–$${p.repairTotal[1]}).`}
            />
          </div>
        </Card>
      )}

      <Card icon="car" title="الفحص البصري (يملؤه الميكانيكي)" fr="Contrôle visuel (rempli par le mécanicien)">
        <div className="checklist">
          {CHECKLIST.map((c) => (
            <div key={c.id} className="ck-row">
              <Bi ar={c.ar} fr={c.fr} />
              <div className="seg">
                {VALS.map(([v, ar, fr]) => (
                  <button
                    key={v}
                    className={"seg-b " + v + (checklist[c.id] === v ? " on" : "")}
                    onClick={() => {
                      const cl = { ...checklist, [c.id]: checklist[c.id] === v ? ("unknown" as CheckValue) : v };
                      setChecklist(cl);
                      persist(cl, notes);
                    }}
                  >
                    <Bi ar={ar} fr={fr} />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <label className="field" style={{ marginTop: 12 }}>
          <Bi ar="ملاحظات الميكانيكي" fr="Remarques du mécanicien" />
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => persist(checklist, notes)} />
        </label>
      </Card>

      <div className="alert info">
        <Ico name="alert" />
        <Bi
          ar="تقرير تقديري مبني على قراءة العقول والفحص البصري. العمر الباقي للمحرك ونسبة النصح أرقام افتراضية للمساعدة على القرار، وليست ضمانًا."
          fr="Rapport indicatif basé sur la lecture des calculateurs et le contrôle visuel. Durée de vie et recommandation sont des estimations, pas une garantie."
        />
      </div>

      <div className="row wrap noprint" style={{ marginTop: 12 }}>
        <Btn icon="print" kind="primary" ar="طباعة التقرير / PDF" fr="Imprimer / PDF" onClick={() => window.print()} />
        <Btn icon="scan" ar="إعادة الفحص" fr="Refaire le contrôle" disabled={!canRun || busy} onClick={onRun} />
      </div>
    </div>
  );
}

function Ring({ value, level }: { value: number; level: string }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const color = level === "buy" ? "var(--ok)" : level === "negotiate" ? "var(--warn)" : "var(--bad)";
  return (
    <svg viewBox="0 0 120 120" className="gauge ring" role="img" aria-label={`نسبة النصح ${value}%`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--bg-2)" strokeWidth="11" />
      <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} transform="rotate(-90 60 60)" />
      <text x="60" y="62" textAnchor="middle" fontSize="28" fontWeight="700" fill="currentColor">
        {value}%
      </text>
      <text x="60" y="80" textAnchor="middle" fontSize="8" fill="var(--muted)">
        نصيحة الشراء · Achat
      </text>
    </svg>
  );
}
