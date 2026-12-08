import { useRef, useState } from "react";
import type { Elm327 } from "../obd/elm327";
import type { SavedReport } from "../storage";
import { workshop } from "../workshop";
import { discoverMileageDids } from "../analysis/fullScan";
import { MILEAGE_SCAN_RANGES, BRAND_NAMES } from "../kb/brands";
import { CAUSES } from "../kb/causes";
import { CAUSE_FR } from "../i18n/fr";
import { Bi, Btn, Card } from "./kit";

export function WorkshopView({ elm, report, history, onOpen, onDelete }: { elm: Elm327 | null; report: SavedReport | null; history: SavedReport[]; onOpen: (r: SavedReport) => void; onDelete: (id: string) => void }) {
  const cases = workshop.cases();
  const confirmed = cases.filter((c) => c.confirmedCause);
  const [, force] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <main>
      <Card icon="workshop" title="ذاكرة الورشة">
        <div className="stats">
          <div>
            <b>{Object.keys(JSON.parse(workshop.export()).vehicles).length}</b>
            <Bi ar="سيارة" fr="véhicules" />
          </div>
          <div>
            <b>{cases.length}</b>
            <Bi ar="فحص" fr="diagnostics" />
          </div>
          <div>
            <b>{confirmed.length}</b>
            <Bi ar="إصلاح مؤكد" fr="réparations confirmées" />
          </div>
          <div>
            <b>{workshop.learned().length}</b>
            <Bi ar="موقع كيلومتراج مُتعلَّم" fr="emplacements km appris" />
          </div>
        </div>
        <div className="row wrap noprint">
          <Btn
            icon="download"
            ar="نسخة احتياطية (تصدير)"
            fr="Sauvegarde (export)"
            onClick={() => {
              const blob = new Blob([workshop.export()], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `workshop-backup-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
            }}
          />
          <Btn icon="report" ar="استيراد نسخة" fr="Importer" onClick={() => fileRef.current?.click()} />
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                workshop.import(await f.text());
                force((x) => x + 1);
                alert("تم الاستيراد.");
              } catch (err) {
                alert("فشل الاستيراد: " + (err instanceof Error ? err.message : err));
              }
            }}
          />
        </div>
      </Card>

      <MileageWizard elm={elm} report={report} onLearned={() => force((x) => x + 1)} />

      <Card icon="list" title="سجل الفحوصات">
        {history.length === 0 && <p className="muted">لا توجد فحوصات محفوظة بعد.</p>}
        <ul className="history">
          {history.map((h, i) => {
            const prev = history.slice(i + 1).find((x) => x.scan.vehicle.vin && x.scan.vehicle.vin === h.scan.vehicle.vin);
            const delta = prev ? h.result.healthScore - prev.result.healthScore : null;
            const c = cases.find((x) => x.id === h.id);
            return (
              <li key={h.id}>
                <button className="link" onClick={() => onOpen(h)}>
                  <b>{h.scan.vehicle.label || h.full?.make || h.scan.vehicle.vin || "سيارة"}</b> — {new Date(h.scan.date).toLocaleString("ar")}
                </button>
                <span className={"score s" + Math.min(3, Math.floor(h.result.healthScore / 25))}>{h.result.healthScore}</span>
                {delta !== null && delta !== 0 && <span className={delta > 0 ? "up" : "down"}>{delta > 0 ? `▲${delta}` : `▼${-delta}`}</span>}
                {h.mileage?.status === "rolled_back" && <span className="tag bad">عداد مُرجَع · Compteur trafiqué</span>}
                {c?.confirmedCause && <span className="tag ok">✓ {CAUSES[c.confirmedCause]?.name} · {CAUSE_FR[c.confirmedCause]}</span>}
                <span className="muted">{h.result.dtcs.map((d) => d.code).join(" ") || "بدون أكواد"}</span>
                <button className="icon-btn" title="حذف" onClick={() => onDelete(h.id)}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
    </main>
  );
}

/** Teach the program where a car model stores its mileage, using a car whose real mileage is known. */
function MileageWizard({ elm, report, onLearned }: { elm: Elm327 | null; report: SavedReport | null; onLearned: () => void }) {
  const full = report?.full;
  const [ecuReq, setEcuReq] = useState<number | "">("");
  const [known, setKnown] = useState("");
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [hits, setHits] = useState<{ did: number; encoding: string; km: number }[] | null>(null);
  const cancel = useRef(false);

  return (
    <Card icon="odometer" title="معالج اكتشاف أماكن الكيلومتراج">
      <p className="muted">
        على سيارة تعرف كيلومتراجها الحقيقي (عدادها سليم): اختر عقلًا، اكتب الرقم المعروض، وسيبحث البرنامج عن المكان الذي يخزّنه فيه. بعد الحفظ يقرأه تلقائيًا في كل سيارة من نفس الماركة.
      </p>
      {!elm || !full ? (
        <p>اتصل بالسيارة وشغّل «تشخيص شامل» أولًا.</p>
      ) : (
        <>
          <div className="row wrap">
            <label>
              العقل
              <select value={ecuReq} onChange={(e) => setEcuReq(e.target.value ? Number(e.target.value) : "")}>
                <option value="">— اختر —</option>
                {full.ecus.map((e) => (
                  <option key={e.addr.req} value={e.addr.req}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              الكيلومتراج الحقيقي
              <input type="number" value={known} onChange={(e) => setKnown(e.target.value)} placeholder="مثال: 134200" />
            </label>
          </div>
          <div className="row">
            {!busy ? (
              <Btn
                kind="primary"
                icon="scan"
                ar="ابحث (عدة دقائق)"
                fr="Rechercher (quelques minutes)"
                disabled={ecuReq === "" || !known}
                onClick={async () => {
                  const ecu = full.ecus.find((e) => e.addr.req === ecuReq)!.addr;
                  setBusy(true);
                  setHits(null);
                  cancel.current = false;
                  try {
                    setHits(await discoverMileageDids(elm, ecu, Number(known), MILEAGE_SCAN_RANGES, setPct, () => cancel.current));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            ) : (
              <>
                <Btn icon="stop" ar="إيقاف" fr="Arrêter" onClick={() => (cancel.current = true)} />
                <span className="muted">{Math.round(pct * 100)}%</span>
              </>
            )}
          </div>
          {hits && hits.length === 0 && <p>لم يُعثر على الرقم في هذا العقل. جرّب عقلًا آخر.</p>}
          {hits?.map((h) => (
            <div key={h.did} className="row wrap hit">
              <span className="mono">DID 0x{h.did.toString(16).toUpperCase()}</span>
              <span>{h.km.toLocaleString("ar")} كم</span>
              <span className="muted">{h.encoding}</span>
              <Btn
                icon="check"
                ar="احفظ هذا الموقع"
                fr="Enregistrer"
                onClick={() => {
                  workshop.learn({ brand: full.brand, req: ecuReq as number, did: h.did, encoding: h.encoding as never });
                  onLearned();
                  alert(`تم الحفظ لماركة ${BRAND_NAMES[full.brand]}.`);
                }}
              />
            </div>
          ))}
        </>
      )}
    </Card>
  );
}
