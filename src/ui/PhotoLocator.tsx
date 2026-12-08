import { useState } from "react";
import { locatePart, photoToJpeg, type LocatedPart } from "../agent/vision";
import { Bi, Ico } from "./kit";

/** Take a photo of the engine bay; Claude draws a box around the part on that photo. */
export function PhotoLocator({ apiKey, part, car }: { apiKey: string; part: { ar: string; fr: string }; car: string }) {
  const [img, setImg] = useState<string | null>(null);
  const [res, setRes] = useState<LocatedPart | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (!apiKey)
    return (
      <p className="muted photo-loc">
        <Bi ar="لتحديد القطعة على صورة محركك، أضف مفتاح Claude في الإعدادات." fr="Ajoutez la clé Claude dans Réglages pour repérer la pièce sur photo." />
      </p>
    );

  return (
    <div className="photo-loc">
      <label className="btn primary" style={{ width: "100%", justifyContent: "center" }}>
        <Ico name="camera" />
        <Bi ar={busy ? "جارٍ البحث في الصورة…" : "حدّد القطعة على صورة محرك هذه السيارة"} fr={busy ? "Analyse de la photo…" : undefined} />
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
            setErr("");
            setRes(null);
            setBusy(true);
            try {
              const p = await photoToJpeg(f);
              setImg(p.url);
              setRes(await locatePart(apiKey, p.data, part, car));
            } catch (x) {
              setErr(x instanceof Error ? x.message : String(x));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {err && <div className="alert bad" style={{ marginTop: 8 }}>{err}</div>}
      {img && (
        <div className="photo-frame">
          <img src={img} alt="" />
          {res?.found && (
            <div className="photo-box" style={{ left: `${res.x * 100}%`, top: `${res.y * 100}%`, width: `${res.w * 100}%`, height: `${res.h * 100}%` }}>
              <span>{part.fr}</span>
            </div>
          )}
        </div>
      )}
      {res && (
        <p className="muted" style={{ marginTop: 8 }}>
          <span className={"tag " + (res.found ? (res.confidence >= 0.7 ? "ok" : "warn") : "bad")}>
            {res.found ? `ثقة ${Math.round(res.confidence * 100)}%` : "غير ظاهرة · Non visible"}
          </span>{" "}
          <Bi ar={res.note_ar} fr={res.note_fr} />
          <br />
          <Bi ar="تحديد تقريبي: تأكد بعينك قبل الفك." fr="Repérage approximatif : vérifiez visuellement avant démontage." />
        </p>
      )}
    </div>
  );
}
