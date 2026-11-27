/**
 * Factory state vs current state: swapped modules, uncoded modules, software that differs from identical
 * cars seen in the workshop, and signs of emission systems disabled by software.
 */
import type { FullScan } from "./fullScan";
import type { Sample } from "./types";

export interface FactoryFinding {
  status: "ok" | "warn" | "bad" | "info";
  title: string;
  detail: string;
  ecu?: string;
}

export interface FleetInfo {
  /** part number → software versions seen on other cars in the workshop, with counts */
  swByPart: Record<string, Record<string, number>>;
}

export function analyzeFactory(scan: FullScan, samples: Sample[], fuel: "gasoline" | "diesel", fleet?: FleetInfo): FactoryFinding[] {
  const out: FactoryFinding[] = [];
  const carVin = scan.vin ?? majorityVin(scan);

  // 1. VIN stored in every module
  let mism = 0;
  for (const e of scan.ecus) {
    if (!e.vin) continue;
    const v = e.vin.replace(/[^A-Z0-9]/gi, "").toUpperCase();
    if (/^0+$|^F+$|^$/.test(v) || v.length < 11) {
      out.push({ status: "warn", ecu: e.name, title: `${e.name}: لا يحتوي رقم هيكل`, detail: "العقل جديد أو مُستبدل ولم يُبرمج عليه رقم الهيكل بعد." });
      continue;
    }
    if (carVin && v !== carVin.toUpperCase()) {
      mism++;
      out.push({
        status: "bad",
        ecu: e.name,
        title: `${e.name}: رقم الهيكل لا يطابق السيارة`,
        detail: `داخل العقل: ${v} — السيارة: ${carVin}. العقل مأخوذ من سيارة أخرى (مستعمل أو من سيارة مسروقة/مصدومة). تحقق من مصدره، وقد يسبب أعطالًا في التكويد.`,
      });
    }
  }
  const withVin = scan.ecus.filter((e) => e.vin).length;
  if (withVin && !mism) out.push({ status: "ok", title: "تطابق رقم الهيكل", detail: `رقم الهيكل متطابق في ${withVin} عقول.` });

  // 2. software compared with identical modules in the workshop fleet
  if (fleet) {
    for (const e of scan.ecus) {
      if (!e.partNumber || !e.swVersion) continue;
      const seen = fleet.swByPart[e.partNumber];
      if (!seen) continue;
      const total = Object.values(seen).reduce((a, b) => a + b, 0);
      const same = seen[e.swVersion] ?? 0;
      const top = Object.entries(seen).sort((a, b) => b[1] - a[1])[0];
      if (total >= 2 && same === 0) {
        out.push({
          status: "warn",
          ecu: e.name,
          title: `${e.name}: نسخة برنامج غير مألوفة`,
          detail: `النسخة ${e.swVersion} لم تظهر في ${total} سيارة بنفس رقم القطعة ${e.partNumber} (الأشيع: ${top[0]}). قد يكون العقل معدّل البرمجة (Reprogrammation/Stage) أو بتحديث نادر.`,
        });
      }
    }
  }

  // 3. emission systems disabled (diesel)
  const running = samples.filter((s) => (s.v.rpm ?? 0) > 500);
  if (fuel === "diesel" && running.length >= 5) {
    const egr = running.map((s) => s.v.egrCmd).filter((x): x is number => x !== undefined);
    if (egr.length >= 5 && Math.max(...egr) < 0.5) {
      out.push({ status: "bad", title: "صمام EGR معطّل برمجيًا", detail: "الكمبيوتر يطلب فتحة EGR = 0% دائمًا، حتى في الخمول والمحرك ساخن. هذا غير موجود في برمجة المصنع: علامة على إلغاء EGR ببرمجة معدلة." });
    }
    const dpf = running.map((s) => s.v.dpfDelta).filter((x): x is number => x !== undefined);
    const high = running.filter((s) => (s.v.rpm ?? 0) > 2000).map((s) => s.v.dpfDelta).filter((x): x is number => x !== undefined);
    if (dpf.length >= 5 && high.length >= 2 && Math.max(...dpf.map(Math.abs)) < 0.1) {
      out.push({ status: "bad", title: "فلتر DPF ملغى أو حساسه مفصول", detail: "فرق ضغط DPF صفر ثابت حتى عند 2500 دورة. في السيارة الأصلية يرتفع مع الدورات. إما أن الفلتر أُزيل (مع برمجة) أو أن خراطيم/حساس الضغط مفصولة." });
    }
  }
  if (!out.some((f) => f.status !== "ok")) out.push({ status: "ok", title: "لا توجد علامات تعديل", detail: "لم نجد ما يخالف حالة المصنع في البيانات المتاحة." });
  return out;
}

function majorityVin(scan: FullScan): string | null {
  const c: Record<string, number> = {};
  for (const e of scan.ecus) if (e.vin && e.vin.length === 17) c[e.vin] = (c[e.vin] ?? 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
