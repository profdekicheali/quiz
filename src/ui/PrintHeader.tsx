import type { ClientInfo } from "../storage";
import { getPref } from "../storage";

/** Document header for printed reports: workshop logo and details, customer and vehicle. */
export function PrintHeader({ title, titleFr, client, car, vin, date }: { title: string; titleFr: string; client?: ClientInfo; car?: string; vin?: string | null; date: string }) {
  const logo = getPref("workshopLogo", "");
  const name = getPref("workshopName", "");
  const phone = getPref("workshopPhone", "");
  const address = getPref("workshopAddress", "");
  const row = (ar: string, fr: string, v?: string | null) =>
    v ? (
      <div className="ph-row">
        <span className="ph-k">
          {ar} <small>{fr}</small>
        </span>
        <b dir="auto">{v}</b>
      </div>
    ) : null;
  return (
    <header className="print-header">
      <div className="ph-shop">
        {logo && <img src={logo} alt="" className="ph-logo" />}
        <div>
          {name && <div className="ph-name">{name}</div>}
          {address && <div className="ph-sub">{address}</div>}
          {phone && <div className="ph-sub" dir="ltr">{phone}</div>}
        </div>
      </div>
      <div className="ph-doc">
        <div className="ph-title">
          {title} <small>{titleFr}</small>
        </div>
        <div className="ph-sub">{new Date(date).toLocaleString("fr-FR")}</div>
      </div>
      <div className="ph-info">
        {row("صاحب السيارة", "Propriétaire", client?.owner)}
        {row("الهاتف", "Tél.", client?.phone)}
        {row("الماتريكيل", "Immatriculation", client?.plate)}
        {row("السيارة", "Véhicule", [client?.make, client?.model].filter(Boolean).join(" ") || car)}
        {row("رقم الهيكل", "VIN", vin || client?.cgVin)}
        {row("أول تسجيل", "1ère MEC", client?.firstReg)}
      </div>
    </header>
  );
}
