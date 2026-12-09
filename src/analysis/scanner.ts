import type { Elm327 } from "../obd/elm327";
import type { LiveKey } from "../obd/pids";
import type { Phase, Sample, ScanData } from "./types";

export const SCAN_KEYS: LiveKey[] = ["rpm", "speed", "load", "throttle", "coolant", "iat", "map", "maf", "stft1", "ltft1", "stft2", "ltft2", "timing", "o2b1s1", "o2b1s2", "moduleVoltage", "runtime"];
const O2_KEYS: LiveKey[] = ["o2b1s1", "o2b1s2", "rpm"];
export const DIESEL_KEYS: LiveKey[] = ["rpm", "speed", "load", "throttle", "coolant", "iat", "map", "maf", "railCmd", "railAct", "boostCmd", "boostAct", "egrCmd", "egrError", "dpfDelta", "fuelRate", "moduleVoltage", "runtime"];

export interface ScanOptions {
  deep: boolean;
  idleSeconds: number;
  highSeconds: number;
  o2Seconds?: number;
  vehicle: ScanData["vehicle"];
  symptoms: string[];
  onProgress: (pct: number, label: string) => void;
  /** called before a phase that needs the driver to do something; resolve when ready */
  onPhase?: (phase: Phase) => Promise<void>;
  signal?: { cancelled: boolean };
}

export async function runScan(elm: Elm327, o: ScanOptions): Promise<ScanData> {
  const p = o.onProgress;
  p(2, "قراءة رقم الهيكل VIN");
  const vin = await elm.readVin().catch(() => null);
  p(6, "قياس جهد البطارية");
  const volts = await elm.readBatteryVoltage().catch(() => null);
  const rpmNow = (await elm.readLive(["rpm"])).rpm ?? 0;
  p(10, "قراءة الأكواد المخزنة (Mode 03)");
  const stored = await elm.readDtcs("03");
  p(15, "قراءة الأكواد المعلقة (Mode 07)");
  const pending = await elm.readDtcs("07");
  p(20, "قراءة الأكواد الدائمة (Mode 0A)");
  const permanent = await elm.readDtcs("0A");
  p(25, "قراءة لقطة التجميد (Freeze Frame)");
  const freeze = await elm.readFreezeFrame().catch(() => null);
  p(30, "قراءة حالة أنظمة المراقبة");
  const monitors = await elm.readMonitorStatus().catch(() => null);

  const samples: Sample[] = [];
  const t0 = Date.now();
  const collect = async (phase: Phase, seconds: number, keys: LiveKey[], from: number, to: number, label: string) => {
    const end = Date.now() + seconds * 1000;
    const startT = Date.now();
    while (Date.now() < end && !o.signal?.cancelled) {
      const v = await elm.readLive(keys);
      samples.push({ t: Date.now() - t0, phase, v });
      const frac = (Date.now() - startT) / (seconds * 1000);
      p(Math.round(from + (to - from) * Math.min(1, frac)), label);
      if (rpmNow < 300 && (v.rpm ?? 0) < 300 && samples.length >= 3) break; // engine off: a few samples is enough
    }
  };

  const diesel = o.vehicle.fuel === "diesel";
  const keys = diesel ? DIESEL_KEYS : SCAN_KEYS;
  await o.onPhase?.("idle");
  await collect("idle", o.idleSeconds, keys, 32, o.deep ? 60 : 95, "تسجيل البيانات الحية في الخمول");
  if (o.deep && rpmNow > 300 && !o.signal?.cancelled) {
    await o.onPhase?.("high");
    await collect("high", o.highSeconds, keys, 60, diesel ? 97 : 85, "تسجيل البيانات عند 2500 دورة");
    if (!diesel) await collect("o2", o.o2Seconds ?? 8, O2_KEYS, 85, 97, "اختبار سرعة حساسات الأكسجين");
    await o.onPhase?.("idle");
  }
  p(100, "اكتمل الفحص");
  return {
    date: new Date().toISOString(),
    vehicle: { ...o.vehicle, vin },
    adapter: elm.transportName,
    protocol: elm.protocol,
    dtcs: { stored, pending, permanent },
    freeze: freeze && freeze.dtc ? freeze : null,
    monitors,
    battery: { volts, engineRunning: rpmNow > 300 },
    samples,
    symptoms: o.symptoms,
  };
}
