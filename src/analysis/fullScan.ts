/**
 * Full vehicle scan: discover every ECU, read its identity (VIN, part number, software), its fault codes
 * and every mileage location we know or have learned for this brand.
 */
import type { Elm327 } from "../obd/elm327";
import { UdsClient, ID_DIDS, didAscii, FTB, readSnapshot, type EcuAddr, type UdsDtc, type DtcSnapshot } from "../obd/uds";
import { ECU_TABLES, MILEAGE_DIDS, brandFromVin, decodeMileage, ecuName, fullRange11, fullRange29, type Brand, type MileageEncoding } from "../kb/brands";
import { lookupDtc, type Severity } from "../kb/dtcs";

export interface EcuMileage {
  did: number;
  encoding: MileageEncoding;
  km: number;
  verified: boolean;
  learned?: boolean;
}

export interface EcuReport {
  addr: EcuAddr;
  name: string;
  short: string;
  nameVerified: boolean;
  vin: string | null;
  partNumber: string | null;
  swVersion: string | null;
  systemName: string | null;
  serial: string | null;
  dtcs: (UdsDtc & { desc: string; severity: Severity; ftbText: string; snapshot?: DtcSnapshot[] | null })[];
  mileage: EcuMileage[];
  readError?: string;
}

export interface FullScan {
  date: string;
  vin: string | null;
  brand: Brand;
  make: string;
  year: number | null;
  ecus: EcuReport[];
  obd: { odometer: number | null; distSinceClear: number | null; distMil: number | null };
  mode: "quick" | "full";
  durationMs: number;
}

export interface LearnedMileage {
  brand: Brand;
  /** request ID of the ECU */
  req: number;
  did: number;
  encoding: MileageEncoding;
}

export interface FullScanOptions {
  mode: "quick" | "full";
  learned?: LearnedMileage[];
  onProgress?: (pct: number, label: string) => void;
  cancelled?: () => boolean;
}

export async function runFullScan(elm: Elm327, o: FullScanOptions): Promise<FullScan> {
  const t0 = Date.now();
  const p = o.onProgress ?? (() => {});
  p(1, "قراءة رقم الهيكل");
  const vin = await elm.readVin().catch(() => null);
  const { brand, make, year } = brandFromVin(vin);
  const obdLive = await elm.readLive(["odometer", "distSinceClear", "distMil"]).catch(() => ({}) as Record<string, number>);

  const uds = new UdsClient(elm);
  const ext = elm.is29bit;
  try {
    p(4, `البحث عن العقول (${make})`);
    const table = ext ? [] : ECU_TABLES[brand].map(({ req, res }) => ({ req, res }));
    let candidates: EcuAddr[] = table;
    if (o.mode === "full" || ext) {
      const all = ext ? fullRange29() : fullRange11();
      candidates = [...table, ...all.filter((a) => !table.some((t) => t.req === a.req))];
    }
    const found = await uds.discover(
      candidates,
      (f, n) => p(4 + Math.round(f * 46), `البحث عن العقول… وُجد ${n}`),
      o.cancelled,
    );
    found.sort((a, b) => a.req - b.req);

    const ecus: EcuReport[] = [];
    for (let i = 0; i < found.length; i++) {
      if (o.cancelled?.()) break;
      const addr = found[i];
      const nm = ecuName(brand, addr);
      p(50 + Math.round((i / Math.max(1, found.length)) * 48), `قراءة ${nm.name}`);
      const rep: EcuReport = { addr, name: nm.name, short: nm.short, nameVerified: nm.verified, vin: null, partNumber: null, swVersion: null, systemName: null, serial: null, dtcs: [], mileage: [] };
      try {
        rep.vin = didAscii(await uds.readDid(addr, ID_DIDS.vin));
        rep.partNumber = didAscii(await uds.readDid(addr, ID_DIDS.partNumber));
        rep.swVersion = didAscii(await uds.readDid(addr, ID_DIDS.swVersion));
        rep.systemName = didAscii(await uds.readDid(addr, ID_DIDS.systemName));
        rep.serial = didAscii(await uds.readDid(addr, ID_DIDS.serial));
        if (!nm.verified && rep.systemName) rep.name = `${rep.systemName} (0x${addr.req.toString(16).toUpperCase()})`;
        const dtcs = (await uds.readDtcs(addr)) ?? [];
        rep.dtcs = dtcs.map((d) => {
          const info = lookupDtc(d.code);
          return { ...d, desc: info.desc, severity: info.severity, ftbText: FTB[d.ftb] ?? `نوع الخلل 0x${d.ftb.toString(16).toUpperCase()}` };
        });
        // freeze frame of each fault in this module (first 6 faults to keep the scan fast)
        for (const d of rep.dtcs.slice(0, 6)) d.snapshot = await readSnapshot(uds, addr, d).catch(() => null);
        // mileage: brand candidates for this ECU type + locations learned in the workshop
        const cands = [
          ...(MILEAGE_DIDS[brand] ?? []).filter((m) => m.ecuShort === rep.short).map((m) => ({ did: m.did, encoding: m.encoding, verified: m.verified, learned: false })),
          ...(o.learned ?? []).filter((l) => l.brand === brand && l.req === addr.req).map((l) => ({ did: l.did, encoding: l.encoding, verified: true, learned: true })),
        ];
        for (const c of cands) {
          if (rep.mileage.some((m) => m.did === c.did)) continue;
          const raw = await uds.readDid(addr, c.did);
          const km = raw ? decodeMileage(raw, c.encoding) : null;
          if (km !== null && km > 0 && km < 2_000_000) rep.mileage.push({ ...c, km });
        }
      } catch (e) {
        rep.readError = e instanceof Error ? e.message : String(e);
      }
      ecus.push(rep);
    }
    p(100, "اكتمل المسح الشامل");
    return {
      date: new Date().toISOString(),
      vin,
      brand,
      make,
      year,
      ecus,
      obd: { odometer: obdLive.odometer ?? null, distSinceClear: obdLive.distSinceClear ?? null, distMil: obdLive.distMil ?? null },
      mode: o.mode,
      durationMs: Date.now() - t0,
    };
  } finally {
    await uds.exit();
  }
}

/** Mileage discovery wizard: find which DIDs of one ECU hold a known mileage value. */
export async function discoverMileageDids(
  elm: Elm327,
  ecu: EcuAddr,
  knownKm: number,
  ranges: [number, number][],
  onProgress?: (f: number) => void,
  cancelled?: () => boolean,
): Promise<{ did: number; encoding: MileageEncoding; km: number }[]> {
  const uds = new UdsClient(elm);
  const hits: { did: number; encoding: MileageEncoding; km: number }[] = [];
  const total = ranges.reduce((a, [s, e]) => a + (e - s + 1), 0);
  let n = 0;
  const encs: MileageEncoding[] = ["u24", "u32", "u24x10", "u32x10", "u16x10", "bcd"];
  try {
    for (const [s, e] of ranges) {
      for (let did = s; did <= e; did++) {
        if (cancelled?.()) return hits;
        n++;
        if (n % 8 === 0) onProgress?.(n / total);
        const raw = await uds.readDid(ecu, did);
        if (!raw || raw.length < 2) continue;
        for (const enc of encs) {
          const km = decodeMileage(raw, enc);
          if (km !== null && Math.abs(km - knownKm) <= Math.max(30, knownKm * 0.01)) {
            hits.push({ did, encoding: enc, km });
            break;
          }
        }
      }
    }
  } finally {
    await uds.exit();
  }
  onProgress?.(1);
  return hits;
}
