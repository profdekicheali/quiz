import { useState } from "react";
import type { ClientInfo } from "../storage";
import { photoToJpeg } from "../agent/vision";
import { Bi, Card, Ico } from "./kit";

const FIELDS: [keyof ClientInfo, string, string, string?][] = [
  ["owner", "اسم صاحب السيارة", "Propriétaire"],
  ["phone", "الهاتف", "Téléphone", "tel"],
  ["plate", "رقم التسجيل (الماتريكيل)", "Immatriculation"],
  ["cgVin", "رقم الهيكل في البطاقة الرمادية", "N° de châssis (carte grise)"],
  ["make", "الماركة", "Marque"],
  ["model", "الطراز", "Type / modèle"],
  ["firstReg", "أول تسجيل", "1ère mise en circulation"],
  ["fuel", "الطاقة", "Énergie"],
];

/** Customer & registration data, typed or read from a photo of the carte grise. */
export function ClientCard({ client, onChange, apiKey, ecuVin }: { client: ClientInfo; onChange: (c: ClientInfo) => void; apiKey: string; ecuVin?: string | null }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "info" | "bad"; text: string } | null>(null);
  const cg = (client.cgVin ?? "").replace(/\s/g, "").toUpperCase();
  const mismatch = !!(cg.length >= 11 && ecuVin && ecuVin.toUpperCase() !== cg);

  return (
    <Card
      icon="user"
      title="صاحب السيارة والبطاقة الرمادية"
      fr="Client et carte grise"
      actions={
        apiKey ? (
          <label className="btn primary noprint">
            <Ico name="camera" />
            <Bi ar={busy ? "جارٍ القراءة…" : "صوّر البطاقة الرمادية"} fr={busy ? "Lecture…" : "Photo de la carte grise"} />
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              disabled={busy}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true);
                setMsg(null);
                try {
                  const { readCarteGrise } = await import("../agent/vision");
                  const p = await photoToJpeg(f, 2000);
                  const d = await readCarteGrise(apiKey, p.data);
                  if (!d.readable) {
                    setMsg({ kind: "bad", text: d.note_ar || "الصورة غير واضحة، أعد التصوير." });
                    return;
                  }
                  const keep = (v: string, old?: string) => (v.trim() ? v.trim() : old);
                  onChange({
                    ...client,
                    owner: keep(d.owner, client.owner),
                    plate: keep(d.plate, client.plate),
                    cgVin: keep(d.vin, client.cgVin),
                    make: keep(d.make, client.make),
                    model: keep(d.model, client.model),
                    firstReg: keep(d.first_registration, client.firstReg),
                    fuel: keep(d.fuel, client.fuel),
                  });
                  setMsg({ kind: "info", text: (d.note_ar ? d.note_ar + " " : "") + "راجع المعلومات وصحّح أي خطأ." });
                } catch (x) {
                  setMsg({ kind: "bad", text: x instanceof Error ? x.message : String(x) });
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
        ) : undefined
      }
    >
      {!apiKey && (
        <p className="muted noprint" style={{ marginTop: 0 }}>
          <Bi ar="لقراءة البطاقة الرمادية من صورة، أضف مفتاح Claude في الإعدادات. يمكنك الكتابة يدويًا." fr="Ajoutez la clé Claude pour lire la carte grise en photo, ou saisissez à la main." />
        </p>
      )}
      {msg && <div className={"alert " + msg.kind}>{msg.text}</div>}
      {mismatch && (
        <div className="alert bad">
          <Ico name="alert" />
          <Bi
            ar={`رقم الهيكل في البطاقة الرمادية (${cg}) لا يطابق رقم الهيكل المسجّل في كمبيوتر السيارة (${ecuVin}). تحقق جيدًا: قد يكون الكمبيوتر مبدّلًا أو الأوراق لا تخص هذه السيارة.`}
            fr="Le VIN de la carte grise ne correspond pas à celui du calculateur : vérifiez (calculateur remplacé ou papiers d'un autre véhicule)."
          />
        </div>
      )}
      <div className="client-grid">
        {FIELDS.map(([k, ar, fr, type]) => (
          <label key={k} className="field">
            <Bi ar={ar} fr={fr} />
            <input type={type ?? "text"} dir={k === "cgVin" || k === "plate" || k === "phone" ? "ltr" : undefined} value={client[k] ?? ""} onChange={(e) => onChange({ ...client, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>
        <Bi ar="هذه المعلومات تُحفظ في هذا الجهاز فقط وتظهر في التقرير المطبوع." fr="Données conservées sur cet appareil, affichées sur le rapport imprimé." />
      </p>
    </Card>
  );
}
