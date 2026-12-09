/**
 * Real-mileage check: compare every place the car stores its mileage, plus lower bounds
 * (distance since codes cleared) and the workshop's own history of this VIN.
 */
import type { FullScan } from "./fullScan";

export interface MileageReading {
  source: string;
  km: number;
  kind: "display" | "module" | "lower_bound" | "history" | "snapshot";
  verified: boolean;
  note?: string;
}

export interface MileageVerdict {
  status: "consistent" | "suspicious" | "rolled_back" | "insufficient";
  title: string;
  displayedKm: number | null;
  estimatedRealKm: number | null;
  readings: MileageReading[];
  reasons: string[];
}

const CLUSTER = /^(IC|TDB|KOMBI|IPC)$/i;

export function analyzeMileage(scan: FullScan, history: { date: string; km: number }[] = []): MileageVerdict {
  const readings: MileageReading[] = [];
  for (const e of scan.ecus) {
    for (const m of e.mileage) {
      readings.push({
        source: e.name,
        km: Math.round(m.km),
        kind: CLUSTER.test(e.short) ? "display" : "module",
        verified: m.verified,
        note: m.learned ? "موقع مُكتشف في الورشة" : m.verified ? undefined : "موقع غير مؤكد بعد",
      });
    }
  }
  for (const e of scan.ecus)
    for (const d of e.dtcs)
      for (const sn of d.snapshot ?? [])
        for (const v of sn.values.filter((x) => x.odometer))
          readings.push({ source: `${e.name}: لحظة ظهور العطل ${d.code}`, km: v.value, kind: "snapshot", verified: true, note: "مسجّل في لقطة التجميد" });
  if (scan.obd.odometer) readings.push({ source: "عداد OBD القياسي (PID A6)", km: Math.round(scan.obd.odometer), kind: "display", verified: true });
  if (scan.obd.distSinceClear) readings.push({ source: "المسافة منذ آخر مسح للأكواد (حد أدنى)", km: scan.obd.distSinceClear, kind: "lower_bound", verified: true });
  for (const h of history) readings.push({ source: `زيارة سابقة للورشة ${new Date(h.date).toLocaleDateString("ar")}`, km: h.km, kind: "history", verified: true });

  const display = readings.find((r) => r.kind === "display")?.km ?? null;
  const modules = readings.filter((r) => r.kind === "module").map((r) => r.km);
  const maxModule = modules.length ? Math.max(...modules) : null;
  const reasons: string[] = [];
  let status: MileageVerdict["status"] = "insufficient";

  const tolerance = (km: number) => Math.max(1500, km * 0.03);
  if (display !== null && maxModule !== null) {
    const gap = maxModule - display;
    if (gap > tolerance(maxModule)) {
      status = "rolled_back";
      const who = readings.filter((r) => r.kind === "module" && r.km - display > tolerance(r.km)).map((r) => `${r.source}: ${r.km.toLocaleString("ar")} كم`);
      reasons.push(`العداد يعرض ${display.toLocaleString("ar")} كم، لكن عقولًا أخرى سجلت أكثر بفارق ${gap.toLocaleString("ar")} كم:`, ...who);
    } else if (gap < -tolerance(display)) {
      status = "suspicious";
      reasons.push("العداد أعلى بكثير من العقول الأخرى: قد يكون أحد العقول مبدّلًا (من سيارة أقل كيلومترات) أو لوحة العدادات مبدّلة.");
    } else {
      status = "consistent";
      reasons.push(`كل المصادر متقاربة (${modules.length + 1} مصادر).`);
    }
  } else if (modules.length >= 2) {
    const spread = Math.max(...modules) - Math.min(...modules);
    status = spread > tolerance(Math.max(...modules)) ? "suspicious" : "consistent";
    reasons.push(status === "consistent" ? "العقول التي قرأناها متقاربة." : `فرق كبير بين العقول (${spread.toLocaleString("ar")} كم): قد يكون أحدها مبدّلًا.`);
    reasons.push("لم نقرأ العداد المعروض من لوحة العدادات؛ قارنه يدويًا بالرقم على الشاشة.");
  } else {
    reasons.push("مصادر غير كافية للحكم. استعمل «معالج اكتشاف الكيلومتراج» مرة واحدة على هذا الطراز ليتعلم البرنامج أماكن التخزين.");
  }

  const lower = readings.filter((r) => r.kind === "lower_bound" || r.kind === "history" || r.kind === "snapshot");
  for (const l of lower) {
    if (display !== null && l.km > display + 50) {
      status = "rolled_back";
      reasons.push(`${l.source} = ${l.km.toLocaleString("ar")} كم، وهو أكبر من العداد الحالي (${display.toLocaleString("ar")} كم). هذا مستحيل دون إرجاع العداد.`);
    }
  }

  const unverified = readings.some((r) => !r.verified);
  if (unverified && status !== "insufficient") reasons.push("تنبيه: بعض المواقع لم تُؤكَّد بعد على سيارة حقيقية من هذا الطراز.");

  const titles = { consistent: "الكيلومتراج متسق", suspicious: "الكيلومتراج مشبوه", rolled_back: "العداد مُرجَع غالبًا", insufficient: "بيانات غير كافية" };
  const estimated = Math.max(display ?? 0, maxModule ?? 0, ...lower.map((l) => l.km)) || null;
  return { status, title: titles[status], displayedKm: display, estimatedRealKm: estimated, readings, reasons };
}
