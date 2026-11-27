/**
 * Brand packs: manufacturer identification from the VIN, ECU address tables, and where each ECU
 * may store mileage.
 *
 * IMPORTANT: addresses and DIDs marked `verified: false` are starting points collected from public
 * knowledge and MUST be confirmed on real cars in the workshop. The full-range ECU discovery does not
 * depend on these tables; they only provide names and a faster first pass. Mileage locations are
 * also learned automatically by the mileage-discovery wizard and saved in the workshop database.
 */
import type { EcuAddr } from "../obd/uds";

export type Brand = "vag" | "renault" | "psa" | "toyota" | "hyundai_kia" | "gm" | "chinese" | "other";

export const BRAND_NAMES: Record<Brand, string> = {
  vag: "فولكسفاغن / أودي / سيات / سكودا",
  renault: "رونو / داسيا",
  psa: "بيجو / سيتروين / DS / أوبل حديثة",
  toyota: "تويوتا / لكزس",
  hyundai_kia: "هيونداي / كيا",
  gm: "شيفروليه / GM",
  chinese: "سيارات صينية",
  other: "أخرى",
};

/** World Manufacturer Identifier (first 3 VIN characters) → brand. Not exhaustive. */
const WMI: [RegExp, Brand, string][] = [
  [/^(WVW|WVG|WV1|WV2|3VW|9BW|AAV|1VW|LSV|LFV)/, "vag", "Volkswagen"],
  [/^(WAU|WUA|TRU)/, "vag", "Audi"],
  [/^(VSS|VS6)/, "vag", "Seat"],
  [/^(TMB|TMP)/, "vag", "Skoda"],
  [/^(VF1|VF6|VF8|UU1|VNV|VGA|X7L|93Y|8A1|ADR|MEE|NMT)/, "renault", "Renault / Dacia"],
  [/^(VF3|VR3|VF7|VR7|VXK|VYF|8AD|8AC|VXE)/, "psa", "Peugeot / Citroën / DS"],
  [/^(W0L|W0V)/, "psa", "Opel"],
  [/^(JT|SB1|VNK|NMT|MR0|MHF|4T1|5TD|2T1|AHT|6T1)/, "toyota", "Toyota"],
  [/^(KMH|KMF|TMA|NLH|MAL|5NP|5NM|X7M)/, "hyundai_kia", "Hyundai"],
  [/^(KNA|KND|KNE|U5Y|U6Y|XWE|5XY|3KP)/, "hyundai_kia", "Kia"],
  [/^(1G1|1GN|KL1|KL7|KL8|XUF|XUU|9BG|3G1|6G1|LSG|Y6D|W0X)/, "gm", "Chevrolet / GM"],
  [/^(LVV|LVT|LVU|LNN|LB3|LB2|L6T|LGX|LS5|LS4|LSJ|LDC|LGW|LZW|LJ1|LRW|LFP|LBV|LJD|LMG|LDN|LUR|LVR|HJR|LC0|LGB|LWV|LNB)/, "chinese", "صينية (Chery / Geely / Haval / MG / Changan / BYD …)"],
];

export function brandFromVin(vin?: string | null): { brand: Brand; make: string; year: number | null } {
  const v = (vin ?? "").toUpperCase();
  const hit = WMI.find(([re]) => re.test(v));
  return { brand: hit?.[1] ?? "other", make: hit?.[2] ?? "غير معروف", year: modelYear(v) };
}

/** VIN position 10 model-year code (cycles every 30 years; pick the most recent past year). */
export function modelYear(vin: string): number | null {
  if (vin.length !== 17) return null;
  const codes = "ABCDEFGHJKLMNPRSTVWXY123456789";
  const i = codes.indexOf(vin[9]);
  if (i < 0) return null;
  const now = new Date().getFullYear() + 1;
  let y = 1980 + i;
  while (y + 30 <= now) y += 30;
  return y;
}

export interface EcuDef extends EcuAddr {
  name: string;
  short: string;
  verified: boolean;
}

const E = (req: number, res: number, short: string, name: string, verified = false): EcuDef => ({ req, res, short, name, verified });

/** OBD-II standard: engine and gearbox are reachable on every CAN car. */
const STANDARD: EcuDef[] = [E(0x7e0, 0x7e8, "ECM", "كمبيوتر المحرك", true), E(0x7e1, 0x7e9, "TCM", "كمبيوتر ناقل الحركة", true)];

export const ECU_TABLES: Record<Brand, EcuDef[]> = {
  vag: [
    ...STANDARD,
    E(0x710, 0x77a, "GW", "البوابة Gateway (19)"),
    E(0x713, 0x77d, "ABS", "الفرامل ABS/ESP (03)"),
    E(0x714, 0x77e, "IC", "لوحة العدادات (17)"),
    E(0x715, 0x77f, "SRS", "الوسائد الهوائية (15)"),
    E(0x70e, 0x778, "BCM", "الكهرباء المركزية (09)"),
    E(0x712, 0x77c, "EPS", "التوجيه الكهربائي (44)"),
    E(0x746, 0x7b0, "HVAC", "المكيف (08)"),
  ],
  renault: [
    ...STANDARD,
    E(0x740, 0x760, "ABS", "الفرامل ABS/ESP"),
    E(0x743, 0x763, "IC", "لوحة العدادات"),
    E(0x745, 0x765, "UCH", "وحدة الهيكل UCH/BCM"),
    E(0x752, 0x772, "SRS", "الوسائد الهوائية"),
    E(0x742, 0x762, "EPS", "التوجيه الكهربائي"),
    E(0x744, 0x764, "HVAC", "المكيف"),
  ],
  psa: [
    ...STANDARD,
    E(0x6a8, 0x688, "ABS", "الفرامل ABS/ESP"),
    E(0x772, 0x672, "IC", "لوحة العدادات"),
    E(0x752, 0x652, "BSI", "وحدة الهيكل BSI"),
  ],
  toyota: [
    ...STANDARD,
    E(0x7b0, 0x7b8, "ABS", "الفرامل ABS/VSC"),
    E(0x780, 0x788, "SRS", "الوسائد الهوائية"),
    E(0x7c0, 0x7c8, "IC", "لوحة العدادات"),
    E(0x750, 0x758, "BCM", "وحدة الهيكل"),
    E(0x7a1, 0x7a9, "EPS", "التوجيه الكهربائي"),
  ],
  hyundai_kia: [
    ...STANDARD,
    E(0x7d1, 0x7d9, "ABS", "الفرامل ABS/ESC"),
    E(0x7d2, 0x7da, "SRS", "الوسائد الهوائية"),
    E(0x7c6, 0x7ce, "IC", "لوحة العدادات"),
    E(0x7a0, 0x7a8, "BCM", "وحدة الهيكل BCM"),
    E(0x7d4, 0x7dc, "EPS", "التوجيه الكهربائي MDPS"),
  ],
  gm: [...STANDARD, E(0x243, 0x643, "ABS", "الفرامل EBCM"), E(0x24a, 0x64a, "IC", "لوحة العدادات"), E(0x241, 0x641, "BCM", "وحدة الهيكل BCM"), E(0x247, 0x647, "SRS", "الوسائد الهوائية")],
  chinese: [...STANDARD, E(0x7b0, 0x7b8, "ABS", "الفرامل ABS/ESP"), E(0x7c0, 0x7c8, "IC", "لوحة العدادات"), E(0x750, 0x758, "BCM", "وحدة الهيكل BCM"), E(0x7d2, 0x7da, "SRS", "الوسائد الهوائية")],
  other: STANDARD,
};

/** Every 11-bit diagnostic request ID, response = request + 8 is only a guess; discovery learns the real one. */
export function fullRange11(): EcuAddr[] {
  const out: EcuAddr[] = [];
  for (let id = 0x600; id <= 0x7f7; id++) out.push({ req: id, res: id + 8 });
  return out;
}

/** 29-bit normal-fixed addressing: 18 DA <ecu> F1. */
export function fullRange29(): EcuAddr[] {
  const out: EcuAddr[] = [];
  for (let ecu = 0; ecu <= 0xff; ecu++) {
    if (ecu === 0xf1) continue;
    out.push({ req: 0x18da00f1 | (ecu << 8), res: 0x18daf100 | ecu, ext: true });
  }
  return out;
}

export function ecuName(brand: Brand, addr: EcuAddr): { name: string; short: string; verified: boolean } {
  const hit = ECU_TABLES[brand].find((e) => e.req === addr.req) ?? STANDARD.find((e) => e.req === addr.req);
  if (hit) return { name: hit.name, short: hit.short, verified: hit.verified };
  if (addr.ext) {
    const ecu = (addr.req >> 8) & 0xff;
    if (ecu === 0x10) return { name: "كمبيوتر المحرك", short: "ECM", verified: true };
    if (ecu === 0x18) return { name: "كمبيوتر ناقل الحركة", short: "TCM", verified: true };
    return { name: `عقل 0x${ecu.toString(16).toUpperCase()}`, short: ecu.toString(16).toUpperCase(), verified: false };
  }
  return { name: `عقل 0x${addr.req.toString(16).toUpperCase()}`, short: addr.req.toString(16).toUpperCase(), verified: false };
}

/** Mileage encodings we try when reading or discovering an odometer DID. */
export type MileageEncoding = "u24" | "u32" | "u24x10" | "u32x10" | "u16x10" | "bcd";

export interface MileageDid {
  ecuShort: string;
  did: number;
  encoding: MileageEncoding;
  verified: boolean;
}

/** Starting candidates per brand (unverified). The wizard learns confirmed ones per car model. */
export const MILEAGE_DIDS: Partial<Record<Brand, MileageDid[]>> = {
  vag: [
    { ecuShort: "IC", did: 0x2203, encoding: "u24", verified: false },
    { ecuShort: "ECM", did: 0x295a, encoding: "u24", verified: false },
    { ecuShort: "TCM", did: 0x295a, encoding: "u24", verified: false },
    { ecuShort: "ABS", did: 0x295a, encoding: "u24", verified: false },
  ],
};

/** Ranges scanned by the mileage-discovery wizard. */
export const MILEAGE_SCAN_RANGES: [number, number][] = [
  [0x0100, 0x01ff],
  [0x0200, 0x02ff],
  [0x1000, 0x10ff],
  [0x2200, 0x22ff],
  [0x2900, 0x29ff],
  [0xdd00, 0xddff],
  [0xf400, 0xf4ff],
];

export function decodeMileage(b: number[], enc: MileageEncoding, offset = 0): number | null {
  const x = b.slice(offset);
  const u = (n: number) => (x.length >= n ? x.slice(0, n).reduce((a, v) => a * 256 + v, 0) : null);
  switch (enc) {
    case "u24":
      return u(3);
    case "u32":
      return u(4);
    case "u24x10":
      return u(3) === null ? null : u(3)! / 10;
    case "u32x10":
      return u(4) === null ? null : u(4)! / 10;
    case "u16x10":
      return u(2) === null ? null : u(2)! * 10;
    case "bcd": {
      if (x.length < 3) return null;
      const s = x.slice(0, 4).map((v) => v.toString(16).padStart(2, "0")).join("");
      return /^\d+$/.test(s) ? parseInt(s, 10) : null;
    }
  }
}
