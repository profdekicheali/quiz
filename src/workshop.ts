/**
 * Workshop memory: every car that comes in, every confirmed repair, and every mileage location
 * learned on real cars. This is what makes the analysis improve with use.
 * Stored in this device's browser storage (export/import JSON for backup or moving to another device).
 */
import type { Brand } from "./kb/brands";
import type { LearnedMileage, FullScan } from "./analysis/fullScan";
import type { FleetInfo } from "./analysis/factory";
import type { WorkshopStat } from "./analysis/types";

export interface CaseRecord {
  id: string;
  date: string;
  vin: string | null;
  brand: Brand;
  make: string;
  label?: string;
  fuel: "gasoline" | "diesel";
  codes: string[];
  symptoms: string[];
  suggested: string[];
  confirmedCause?: string;
  confirmedNote?: string;
}

export interface VehicleRecord {
  vin: string;
  brand: Brand;
  make: string;
  label?: string;
  visits: { date: string; km: number | null }[];
  modules: { name: string; req: number; partNumber: string | null; swVersion: string | null }[];
}

interface Db {
  cases: CaseRecord[];
  vehicles: Record<string, VehicleRecord>;
  learned: LearnedMileage[];
}

const KEY = "obd.workshop.v1";
let memory: Db | null = null;

function load(): Db {
  if (memory) return memory;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    memory = raw ? (JSON.parse(raw) as Db) : { cases: [], vehicles: {}, learned: [] };
  } catch {
    memory = { cases: [], vehicles: {}, learned: [] };
  }
  return memory!;
}

function save() {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(load()));
  } catch {
    /* storage unavailable: keep in memory */
  }
}

export const workshop = {
  reset() {
    memory = { cases: [], vehicles: {}, learned: [] };
    save();
  },
  cases(): CaseRecord[] {
    return load().cases;
  },
  saveCase(c: CaseRecord) {
    const db = load();
    db.cases = [c, ...db.cases.filter((x) => x.id !== c.id)].slice(0, 2000);
    save();
  },
  confirm(id: string, causeId: string, note?: string) {
    const c = load().cases.find((x) => x.id === id);
    if (!c) return;
    c.confirmedCause = causeId;
    c.confirmedNote = note;
    save();
  },
  /** Confirmed repairs on cases sharing at least one fault code (same brand counts double). */
  statsFor(codes: string[], brand: Brand): WorkshopStat[] {
    const base = new Set(codes.map((c) => c.slice(0, 5)));
    if (!base.size) return [];
    const similar = load().cases.filter((c) => c.confirmedCause && c.codes.some((x) => base.has(x.slice(0, 5))));
    const weight = (c: CaseRecord) => (c.brand === brand ? 2 : 1);
    const total = similar.reduce((a, c) => a + weight(c), 0);
    const by: Record<string, number> = {};
    for (const c of similar) by[c.confirmedCause!] = (by[c.confirmedCause!] ?? 0) + weight(c);
    return Object.entries(by).map(([causeId, matches]) => ({ causeId, matches, total }));
  },
  similarCases(codes: string[], limit = 8): CaseRecord[] {
    const base = new Set(codes.map((c) => c.slice(0, 5)));
    return load()
      .cases.filter((c) => c.confirmedCause && c.codes.some((x) => base.has(x.slice(0, 5))))
      .slice(0, limit);
  },
  vehicle(vin: string | null): VehicleRecord | null {
    return vin ? load().vehicles[vin] ?? null : null;
  },
  recordVisit(fs: FullScan, km: number | null, label?: string) {
    if (!fs.vin) return;
    const db = load();
    const v = db.vehicles[fs.vin] ?? { vin: fs.vin, brand: fs.brand, make: fs.make, visits: [], modules: [] };
    v.label = label || v.label;
    v.visits.push({ date: fs.date, km });
    v.modules = fs.ecus.map((e) => ({ name: e.name, req: e.addr.req, partNumber: e.partNumber, swVersion: e.swVersion }));
    db.vehicles[fs.vin] = v;
    save();
  },
  /** Earlier visits of this car (for mileage history). */
  history(vin: string | null): { date: string; km: number }[] {
    const v = workshop.vehicle(vin);
    return (v?.visits ?? []).filter((x): x is { date: string; km: number } => x.km !== null);
  },
  /** Software versions seen for each part number across every car in the workshop (except this VIN). */
  fleet(exceptVin?: string | null): FleetInfo {
    const swByPart: FleetInfo["swByPart"] = {};
    for (const v of Object.values(load().vehicles)) {
      if (v.vin === exceptVin) continue;
      for (const m of v.modules) {
        if (!m.partNumber || !m.swVersion) continue;
        (swByPart[m.partNumber] ??= {})[m.swVersion] = (swByPart[m.partNumber][m.swVersion] ?? 0) + 1;
      }
    }
    return { swByPart };
  },
  learned(): LearnedMileage[] {
    return load().learned;
  },
  learn(l: LearnedMileage) {
    const db = load();
    db.learned = [l, ...db.learned.filter((x) => !(x.brand === l.brand && x.req === l.req && x.did === l.did))];
    save();
  },
  export(): string {
    return JSON.stringify(load(), null, 1);
  },
  import(json: string) {
    const d = JSON.parse(json) as Db;
    if (!Array.isArray(d.cases) || typeof d.vehicles !== "object" || !Array.isArray(d.learned)) throw new Error("ملف غير صالح");
    memory = d;
    save();
  },
};
