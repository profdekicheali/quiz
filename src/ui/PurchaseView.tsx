import { useMemo, useState } from "react";
import type { SavedReport } from "../storage";
import { saveReport } from "../storage";
import { analyzePurchase, CHECK_SECTIONS, type CheckValue, type Consumption, type ConsumptionVerdict } from "../analysis/purchase";
import { Bi, Btn, Card, Ico } from "./kit";
import { getPref, setPref, getClientDraft, setClientDraft, type ClientInfo } from "../storage";
import { ClientCard } from "./ClientCard";
import { RoadConsumption } from "./RoadConsumption";
import { CoolingTest } from "./CoolingTest";
import { RoadTest } from "./RoadTest";
import type { Elm327 } from "../obd/elm327";
import type { SimulatorTransport } from "../obd/simulator";
import { PrintHeader } from "./PrintHeader";
import { BodyCheck } from "./BodyDiagram";
import type { BodyMap } from "../analysis/body";

const km = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("fr-FR") + " km");
/** money range kept left-to-right inside Arabic text */
const usd = (c: [number, number]) => `\u2066${c[0]}–${c[1]} $\u2069`;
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

export function PurchaseView({ report, canRun, busy, onRun, onChange, apiKey, elm, sim }: { report: SavedReport | null; canRun: boolean; busy: boolean; onRun: () => void; onChange: (r: SavedReport) => void; apiKey: string; elm?: Elm327 | null; sim?: SimulatorTransport | null }) {
  const [checklist, setChecklist] = useState<Record<string, CheckValue>>(report?.purchase?.checklist ?? {});
  const [consumption, setConsumption] = useState<Consumption>(report?.purchase?.consumption ?? {});
  const [notes, setNotes] = useState(report?.purchase?.notes ?? "");
  const [body, setBody] = useState<BodyMap>(report?.purchase?.body ?? loadDraft());
  const [client, setClient] = useState<ClientInfo>(report?.client ?? getClientDraft());
  const p = useMemo(() => (report ? analyzePurchase(report, { checklist, notes, body, cgVin: client.cgVin, consumption, cooling: report.cooling?.result, road: report.road?.result }) : null), [report, checklist, notes, body, client.cgVin, consumption]);
  const changeClient = (c: ClientInfo) => {
    setClient(c);
    setClientDraft(c);
    if (report) {
      const r = { ...report, client: c, purchase: { checklist, notes, body, consumption } };
      saveReport(r);
      onChange(r);
    }
  };
  const changeBody = (m: BodyMap) => {
    setBody(m);
    setPref("bodyDraft", JSON.stringify(m));
    if (report) {
      const r = { ...report, client, purchase: { checklist, notes, body: m, consumption } };
      saveReport(r);
      onChange(r);
    }
  };

  const saveCons = (c: Consumption) => {
    setConsumption(c);
    if (report) {
      const r = { ...report, client, purchase: { checklist, notes, body, consumption: c } };
      saveReport(r);
      onChange(r);
    }
  };

  const persist = (cl: Record<string, CheckValue>, n: string) => {
    if (!report) return;
    const r = { ...report, client, purchase: { checklist: cl, notes: n, body, consumption } };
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
                <Bi ar={`${r.ar} — ${usd(r.cost)}`} fr={r.fr ? `${r.fr} — ${usd(r.cost)}` : ""} />
              </li>
            ))}
          </ul>
          <div className="alert info">
            <Ico name="deal" />
            <Bi
              ar={`للتفاوض: اطلب تخفيضًا يعادل تكلفة الإصلاح التقديرية: ${usd(p.repairTotal)} (قطع + يد عاملة، أسعار تقريبية).`}
              fr={`Négociation : demandez une remise équivalente au coût estimé des réparations : ${usd(p.repairTotal)}.`}
            />
          </div>
        </Card>
      )}

      <Card icon="gauge" title="الاستهلاك: الزيت، الماء، الوقود" fr="Consommation : huile, liquide, carburant">
        <p className="muted noprint" style={{ marginTop: 0 }}>
          <Bi ar="اسأل صاحب السيارة واكتب جوابه. استهلاك الوقود في الخمول يقيسه الجهاز وحده." fr="Demandez au propriétaire. La consommation au ralenti est mesurée par l'interface." />
        </p>
        <div className="cons-grid">
          <div className="cons-item">
            <label className="field">
              <Bi ar="كم لتر زيت يضيف كل 1000 كم؟" fr="Huile ajoutée (L / 1000 km)" />
              <input type="number" step="0.05" min="0" inputMode="decimal" value={consumption.oilPer1000 ?? ""} onChange={(e) => saveCons({ ...consumption, oilPer1000: e.target.value === "" ? undefined : Number(e.target.value) })} placeholder="0.2" />
            </label>
            <Verdict v={p.consumption.oil} />
          </div>
          <div className="cons-item">
            <div className="field">
              <Bi ar="هل ينقص الماء (سائل التبريد)؟" fr="Perte de liquide de refroidissement ?" />
              <div className="seg">
                {([["none", "أبدًا", "Jamais"], ["some", "أحيانًا", "Parfois"], ["often", "كثيرًا", "Souvent"]] as const).map(([v, ar, fr]) => (
                  <button key={v} className={"seg-b " + (v === "none" ? "good" : v === "some" ? "fair" : "bad") + (consumption.coolant === v ? " on" : "")} onClick={() => saveCons({ ...consumption, coolant: consumption.coolant === v ? undefined : v })}>
                    <Bi ar={ar} fr={fr} />
                  </button>
                ))}
              </div>
            </div>
            <Verdict v={p.consumption.coolant} />
          </div>
          <div className="cons-item">
            <label className="field">
              <Bi ar="استهلاك الوقود حسب صاحبها (لتر/100 كم)" fr="Consommation déclarée (L/100 km)" />
              <input type="number" step="0.1" min="0" inputMode="decimal" value={consumption.fuelL100 ?? ""} onChange={(e) => saveCons({ ...consumption, fuelL100: e.target.value === "" ? undefined : Number(e.target.value) })} placeholder={String(p.consumption.fuel.expected)} />
            </label>
            <div className="muted" style={{ fontSize: "0.82rem" }}>
              <Bi
                ar={`المتوقع لهذا المحرك حوالي ${p.consumption.fuel.expected} ل/100 كم. في الخمول: ${p.consumption.fuel.idleLh ?? "—"} ل/ساعة (المتوقع ${p.consumption.fuel.idleExpected})`}
                fr={`Attendu ≈ ${p.consumption.fuel.expected} L/100 km · ralenti ${p.consumption.fuel.idleLh ?? "—"} L/h (attendu ${p.consumption.fuel.idleExpected})`}
              />
            </div>
            {consumption.measured && (
              <div className="muted" style={{ fontSize: "0.82rem" }}>
                <Bi
                  ar={`المقاس في الطريق: ${consumption.measured.l100} ل/100 كم على ${consumption.measured.km} كم${consumption.measured.km < 1 ? " (مسافة قصيرة جدًا، لا تُحتسب: سُق 1 كم على الأقل)" : ""}`}
                  fr={`Mesuré sur route : ${consumption.measured.l100} L/100 km sur ${consumption.measured.km} km${consumption.measured.km < 1 ? " (trop court, non pris en compte)" : ""}`}
                />
              </div>
            )}
            <Verdict v={p.consumption.fuel} />
          </div>
        </div>
        <div className="noprint">
          <RoadConsumption elm={elm ?? null} sim={sim ?? null} fuel={report.scan.vehicle.fuel} expected={p.consumption.fuel.expected} onDone={(m) => saveCons({ ...consumption, measured: m })} />
        </div>
      </Card>

      <RoadTest
        elm={elm ?? null}
        sim={sim ?? null}
        report={report}
        onChange={(r) => {
          if (r.purchase?.consumption) setConsumption(r.purchase.consumption);
          onChange(r);
        }}
      />
      <CoolingTest elm={elm ?? null} sim={sim ?? null} report={report} onChange={onChange} />

      <Card icon="car" title="الفحص البصري (يملؤه الميكانيكي)" fr="Contrôle visuel (rempli par le mécanicien)">
        {CHECK_SECTIONS.map((sec) => {
          const done = sec.items.filter((i) => checklist[i.id] && checklist[i.id] !== "unknown").length;
          const bad = sec.items.filter((i) => checklist[i.id] === "bad").length;
          return (
            <details key={sec.id} className="ck-sec" open={sec.id === "engine" || sec.id === "suspension"}>
              <summary>
                <Bi ar={sec.ar} fr={sec.fr} />
                <span className="ck-count">
                  {done}/{sec.items.length}
                  {bad > 0 && <span className="tag bad">{bad} ✕</span>}
                </span>
              </summary>
              <div className="checklist">
                {sec.items.map((c) => (
                  <div key={c.id} className={"ck-row" + (!checklist[c.id] || checklist[c.id] === "unknown" ? " empty" : "")}>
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
            </details>
          );
        })}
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

function Verdict({ v }: { v: ConsumptionVerdict }) {
  if (v.level === "unknown") return null;
  return (
    <div className={"cons-v " + v.level}>
      <b>
        <Bi ar={v.ar} fr={v.fr} />
      </b>
      {v.detail && <div className="muted">{v.detail}</div>}
    </div>
  );
}
