import { useState } from "react";
import { getPref, setPref } from "../storage";
import { Bi, Btn, Card, Ico } from "./kit";

/** Workshop identity printed on every report: logo, name, address, phone. */
export function WorkshopSettings() {
  const [logo, setLogo] = useState(getPref("workshopLogo", ""));
  const field = (key: string, ar: string, fr: string, placeholder: string, dir?: "ltr") => (
    <label className="field">
      <Bi ar={ar} fr={fr} />
      <input defaultValue={getPref(key, "")} onChange={(e) => setPref(key, e.target.value)} placeholder={placeholder} dir={dir} />
    </label>
  );
  return (
    <Card icon="workshop" title="هوية الورشة على التقارير" fr="Identité de l'atelier sur les rapports">
      <div className="row wrap" style={{ alignItems: "center", gap: 16 }}>
        <div className="logo-box">{logo ? <img src={logo} alt="" /> : <Ico name="workshop" size={36} />}</div>
        <label className="btn primary">
          <Ico name="camera" />
          <Bi ar={logo ? "تغيير الشعار" : "إضافة شعار الورشة (اللوقو)"} fr={logo ? "Changer le logo" : "Ajouter le logo"} />
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const bmp = await createImageBitmap(f);
              const k = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
              const c = document.createElement("canvas");
              c.width = Math.round(bmp.width * k);
              c.height = Math.round(bmp.height * k);
              c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
              const url = c.toDataURL("image/png");
              setPref("workshopLogo", url);
              setLogo(url);
            }}
          />
        </label>
        {logo && <Btn icon="stop" ar="حذف" fr="Supprimer" onClick={() => (setPref("workshopLogo", ""), setLogo(""))} />}
      </div>
      <div className="client-grid" style={{ marginTop: 14 }}>
        {field("workshopName", "اسم الورشة", "Nom de l'atelier", "Garage …")}
        {field("workshopPhone", "الهاتف", "Téléphone", "0555 …", "ltr")}
        {field("workshopAddress", "العنوان", "Adresse", "الولاية، البلدية…")}
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>
        <Bi ar="تظهر في رأس كل تقرير مطبوع (التشخيص، البيع والشراء)." fr="Affichés en en-tête de chaque rapport imprimé." />
      </p>
    </Card>
  );
}
