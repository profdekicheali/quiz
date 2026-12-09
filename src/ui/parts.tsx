/**
 * Part illustration + where it usually sits in the car (generic: exact placement differs per model).
 */
import type { ReactElement } from "react";

type Icon = "sensor" | "hose" | "coil" | "plug" | "injector" | "pump" | "filter" | "valve" | "battery" | "ecu" | "turbo" | "canister" | "wheel" | "chain" | "thermo" | "alternator" | "engine" | "cap" | "radiator" | "gearbox";
type Zone =
  | "engine_top" | "engine_front" | "engine_block" | "engine_bottom" | "intake" | "air_box" | "exhaust_manifold"
  | "catalyst" | "under_mid" | "rear_exhaust" | "fuel_tank" | "fuel_cap" | "radiator" | "front_bumper"
  | "battery" | "dash" | "gearbox" | "wheel_front" | "wheel_all";

export interface PartInfo {
  ar: string;
  fr: string;
  icon: Icon;
  zone: Zone;
  where: string;
  whereFr: string;
}

const ZONES: Record<Zone, { x: number; y: number; ar: string; fr: string }> = {
  engine_top: { x: 112, y: 104, ar: "أعلى المحرك", fr: "Dessus du moteur" },
  engine_front: { x: 58, y: 118, ar: "مقدمة المحرك (جهة السيور)", fr: "Façade moteur (côté courroies)" },
  engine_block: { x: 110, y: 120, ar: "جسم المحرك", fr: "Bloc moteur" },
  engine_bottom: { x: 112, y: 132, ar: "أسفل المحرك قرب الفولان", fr: "Bas du moteur, côté volant" },
  intake: { x: 142, y: 104, ar: "مشعب السحب", fr: "Collecteur d'admission" },
  air_box: { x: 50, y: 106, ar: "بين علبة فلتر الهواء والخانق", fr: "Entre boîte à air et papillon" },
  exhaust_manifold: { x: 152, y: 126, ar: "مشعب العادم خلف المحرك", fr: "Collecteur d'échappement" },
  catalyst: { x: 182, y: 140, ar: "تحت السيارة بعد المحرك", fr: "Sous le véhicule, après le moteur" },
  under_mid: { x: 230, y: 144, ar: "تحت منتصف السيارة", fr: "Sous le milieu du véhicule" },
  rear_exhaust: { x: 345, y: 140, ar: "مؤخرة العادم", fr: "Échappement arrière" },
  fuel_tank: { x: 288, y: 132, ar: "داخل خزان الوقود تحت المقعد الخلفي", fr: "Dans le réservoir, sous la banquette" },
  fuel_cap: { x: 330, y: 92, ar: "فتحة تعبئة الوقود", fr: "Trappe à carburant" },
  radiator: { x: 40, y: 114, ar: "مقدمة السيارة خلف الشبكة", fr: "Avant, derrière la calandre" },
  front_bumper: { x: 30, y: 128, ar: "داخل الصدام الأمامي", fr: "Dans le pare-chocs avant" },
  battery: { x: 82, y: 104, ar: "زاوية حجرة المحرك", fr: "Coin du compartiment moteur" },
  dash: { x: 200, y: 86, ar: "تحت لوحة القيادة", fr: "Sous la planche de bord" },
  gearbox: { x: 168, y: 118, ar: "خلف المحرك (علبة السرعات)", fr: "Derrière le moteur (boîte)" },
  wheel_front: { x: 100, y: 148, ar: "عند العجلة (خلف القرص)", fr: "Au moyeu de roue" },
  wheel_all: { x: 300, y: 148, ar: "عند كل عجلة", fr: "À chaque roue" },
};

const P = (ar: string, fr: string, icon: Icon, zone: Zone): Omit<PartInfo, "where" | "whereFr"> & { zone: Zone } => ({ ar, fr, icon, zone });

const BY_CAUSE: Record<string, ReturnType<typeof P>> = {
  vacuum_leak: P("خراطيم الفاكيوم وجوان المشعب", "Durites de dépression / joint de collecteur", "hose", "intake"),
  maf_dirty: P("حساس الهواء MAF", "Débitmètre d'air", "sensor", "air_box"),
  fuel_pump_weak: P("مضخة البنزين", "Pompe à essence", "pump", "fuel_tank"),
  fuel_filter: P("فلتر البنزين", "Filtre à essence", "filter", "under_mid"),
  injector_clogged: P("البخاخات", "Injecteurs", "injector", "engine_top"),
  injector_leak: P("البخاخات / منظم الضغط", "Injecteurs / régulateur", "injector", "engine_top"),
  o2_upstream: P("حساس الأكسجين الأمامي", "Sonde lambda amont", "sensor", "exhaust_manifold"),
  o2_downstream: P("حساس الأكسجين الخلفي", "Sonde lambda aval", "sensor", "catalyst"),
  o2_heater: P("حساس الأكسجين (السخان)", "Sonde lambda (chauffage)", "sensor", "exhaust_manifold"),
  catalyst: P("المحفز (الكتلايزر)", "Catalyseur", "canister", "catalyst"),
  exhaust_leak: P("جوان المنفولد / الوصلة المرنة", "Joint de collecteur / flexible", "hose", "exhaust_manifold"),
  pcv: P("صمام PCV", "Clapet PCV", "valve", "engine_top"),
  ignition_coil: P("كويل الإشعال", "Bobine d'allumage", "coil", "engine_top"),
  spark_plug: P("البواجي", "Bougies d'allumage", "plug", "engine_top"),
  low_compression: P("الأسطوانات / جوان الرأس", "Cylindres / joint de culasse", "engine", "engine_block"),
  egr_stuck_open: P("صمام EGR", "Vanne EGR", "valve", "intake"),
  egr_clogged: P("صمام وممرات EGR", "Vanne et conduits EGR", "valve", "intake"),
  evap_cap: P("غطاء خزان الوقود", "Bouchon de réservoir", "cap", "fuel_cap"),
  evap_leak: P("خراطيم EVAP وعلبة الفحم", "Durites EVAP / canister", "canister", "fuel_tank"),
  evap_purge: P("صمام تطهير EVAP", "Électrovanne de purge canister", "valve", "engine_top"),
  thermostat: P("الثرموستات", "Calorstat (thermostat)", "thermo", "engine_front"),
  ect_sensor: P("حساس حرارة الماء", "Sonde de température moteur", "thermo", "engine_front"),
  overheating: P("الرادياتير / المروحة / مضخة الماء", "Radiateur / ventilateur / pompe à eau", "radiator", "radiator"),
  iat_sensor: P("حساس حرارة الهواء", "Sonde de température d'air", "sensor", "air_box"),
  map_sensor: P("حساس MAP", "Capteur MAP", "sensor", "intake"),
  tps: P("الخانق / حساس الدواسة", "Boîtier papillon / capteur pédale", "valve", "intake"),
  throttle_dirty: P("جسم الخانق", "Boîtier papillon", "valve", "intake"),
  crank_cam_sensor: P("حساس الكرنك / الكامة", "Capteur PMH / arbre à cames", "sensor", "engine_bottom"),
  timing_chain: P("سلسلة التوقيت", "Chaîne de distribution", "chain", "engine_front"),
  vvt_solenoid: P("صمام VVT", "Électrovanne de déphaseur", "valve", "engine_top"),
  knock_sensor: P("حساس الطرق", "Capteur de cliquetis", "sensor", "engine_block"),
  battery_weak: P("البطارية", "Batterie", "battery", "battery"),
  alternator: P("الدينمو", "Alternateur", "alternator", "engine_front"),
  wiring_ground: P("أسلاك الأرضي والفيش", "Masses et connecteurs", "hose", "battery"),
  can_wiring: P("شبكة CAN / الوحدات", "Réseau CAN / calculateurs", "ecu", "dash"),
  ecu: P("كمبيوتر المحرك", "Calculateur moteur", "ecu", "battery"),
  wheel_speed: P("حساس سرعة العجلة ABS", "Capteur de roue ABS", "sensor", "wheel_front"),
  trans_fluid: P("زيت ناقل الحركة", "Huile de boîte", "gearbox", "gearbox"),
  trans_solenoid: P("سولينويد ناقل الحركة", "Électrovanne de boîte", "gearbox", "gearbox"),
  vss: P("حساس سرعة السيارة", "Capteur de vitesse véhicule", "sensor", "gearbox"),
  diesel_filter: P("فلتر المازوت", "Filtre à gasoil", "filter", "engine_top"),
  lp_pump: P("مضخة التغذية", "Pompe de gavage", "pump", "fuel_tank"),
  fuel_air_ingress: P("خراطيم المازوت ووصلات الفلتر", "Durites gasoil / raccords filtre", "hose", "engine_top"),
  hp_pump: P("مضخة الضغط العالي", "Pompe haute pression", "pump", "engine_front"),
  rail_regulator: P("منظم الضغط / صمام الكمية", "Régulateur de pression / IMV", "valve", "engine_top"),
  injector_leakoff: P("البخاخات (خط الرجوع)", "Injecteurs (retour)", "injector", "engine_top"),
  injector_diesel: P("بخاخ الديزل", "Injecteur diesel", "injector", "engine_top"),
  boost_leak: P("خراطيم التيربو والإنتركولر", "Durites turbo / intercooler", "hose", "front_bumper"),
  vgt_stuck: P("مشغّل التيربو", "Actuateur de turbo", "turbo", "exhaust_manifold"),
  turbo_worn: P("التيربو", "Turbo", "turbo", "exhaust_manifold"),
  boost_sensor: P("حساس ضغط التيربو", "Capteur de suralimentation", "sensor", "intake"),
  egr_diesel: P("صمام EGR", "Vanne EGR", "valve", "intake"),
  dpf_clogged: P("فلتر DPF", "Filtre à particules (FAP)", "canister", "catalyst"),
  dpf_sensor: P("حساس فرق ضغط DPF", "Capteur de pression FAP", "sensor", "engine_top"),
  maf_diesel: P("حساس الهواء MAF", "Débitmètre d'air", "sensor", "air_box"),
  glow_plugs: P("شمعات التسخين", "Bougies de préchauffage", "plug", "engine_top"),
  oil_level_low: P("الزيت (العصا، التسريبات)", "Huile (jauge, fuites)", "engine", "engine_bottom"),
  oil_sensor: P("حساس ضغط/مستوى الزيت", "Capteur de pression / niveau d'huile", "sensor", "engine_block"),
  oil_pump: P("مضخة الزيت والمصفاة", "Pompe à huile et crépine", "pump", "engine_bottom"),
};

export function partFor(causeId: string): PartInfo | null {
  const p = BY_CAUSE[causeId];
  if (!p) return null;
  const z = ZONES[p.zone];
  return { ...p, where: z.ar, whereFr: z.fr };
}

const S = { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

const ICONS: Record<Icon, ReactElement> = {
  sensor: (
    <g {...S}>
      <rect x="22" y="8" width="20" height="14" rx="3" />
      <path d="M26 22v8h12v-8M28 30v14l4 6 4-6V30" />
      <path d="M32 8V2M28 4c-6-2-14 2-18 8" />
    </g>
  ),
  hose: (
    <g {...S}>
      <path d="M6 44c8 0 10-10 18-10s10 10 18 10 10-10 16-10" strokeWidth={6} opacity={0.35} />
      <path d="M6 44c8 0 10-10 18-10s10 10 18 10 10-10 16-10" />
      <path d="M10 38v12M54 28v12" />
    </g>
  ),
  coil: (
    <g {...S}>
      <rect x="20" y="4" width="24" height="12" rx="3" />
      <path d="M26 16v28h12V16M28 22h8M28 28h8M28 34h8M30 44v12h4V44" />
    </g>
  ),
  plug: (
    <g {...S}>
      <path d="M28 2h8v8h-8zM24 10h16l-2 14H26zM27 24h10v8H27zM30 32h4v16h-4zM32 48v6M28 56h8" />
    </g>
  ),
  injector: (
    <g {...S}>
      <rect x="24" y="2" width="16" height="10" rx="2" />
      <path d="M26 12h12v20H26zM29 32h6v16h-6zM32 48v8M28 60l4-4 4 4" />
      <path d="M40 6h10" />
    </g>
  ),
  pump: (
    <g {...S}>
      <rect x="18" y="12" width="28" height="36" rx="10" />
      <path d="M32 12V4M24 4h16M26 24h12M26 32h12M32 48v10" />
    </g>
  ),
  filter: (
    <g {...S}>
      <rect x="16" y="12" width="32" height="40" rx="6" />
      <path d="M22 18v28M28 18v28M34 18v28M40 18v28M32 12V4M32 52v8" />
    </g>
  ),
  valve: (
    <g {...S}>
      <circle cx="32" cy="30" r="16" />
      <path d="M20 42 44 18M6 30h10M48 30h10M32 6v8" />
    </g>
  ),
  battery: (
    <g {...S}>
      <rect x="6" y="16" width="52" height="34" rx="4" />
      <path d="M14 16v-6h8v6M42 16v-6h8v6M14 30h8M46 26v8M42 30h8" />
    </g>
  ),
  ecu: (
    <g {...S}>
      <rect x="8" y="14" width="48" height="34" rx="4" />
      <path d="M16 14V8M24 14V8M32 14V8M40 14V8M48 14V8M18 26h28M18 34h18" />
    </g>
  ),
  turbo: (
    <g {...S}>
      <circle cx="26" cy="32" r="16" />
      <circle cx="26" cy="32" r="5" />
      <path d="M26 16c6 6 6 10 0 16M42 32h16v-10M10 32H2" />
    </g>
  ),
  canister: (
    <g {...S}>
      <rect x="10" y="18" width="44" height="28" rx="12" />
      <path d="M2 32h8M54 32h8M20 24v16M28 24v16M36 24v16M44 24v16" />
    </g>
  ),
  wheel: (
    <g {...S}>
      <circle cx="32" cy="32" r="24" />
      <circle cx="32" cy="32" r="10" />
    </g>
  ),
  chain: (
    <g {...S}>
      <circle cx="20" cy="18" r="10" />
      <circle cx="44" cy="46" r="12" />
      <path d="M12 24 34 54M28 12l26 28" strokeDasharray="3 3" />
    </g>
  ),
  thermo: (
    <g {...S}>
      <path d="M28 8a4 4 0 0 1 8 0v30a10 10 0 1 1-8 0z" />
      <path d="M32 18v24M42 14h8M42 22h6M42 30h8" />
    </g>
  ),
  alternator: (
    <g {...S}>
      <circle cx="32" cy="32" r="20" />
      <circle cx="32" cy="32" r="6" />
      <path d="M32 12v-6M18 18l-4-4M46 18l4-4M20 46h24" />
    </g>
  ),
  engine: (
    <g {...S}>
      <path d="M10 22h8v-6h16v6h12l6 6h6v16h-6l-6 6H18v-8h-8z" />
      <path d="M24 16v-6h8" />
    </g>
  ),
  cap: (
    <g {...S}>
      <circle cx="32" cy="32" r="20" />
      <path d="M22 32h20M32 22v20" />
    </g>
  ),
  radiator: (
    <g {...S}>
      <rect x="8" y="10" width="48" height="44" rx="3" />
      <path d="M16 10v44M24 10v44M32 10v44M40 10v44M48 10v44" />
    </g>
  ),
  gearbox: (
    <g {...S}>
      <circle cx="24" cy="28" r="12" />
      <circle cx="44" cy="40" r="8" />
      <path d="M24 12v4M24 40v4M8 28h4M36 28h4M44 28v4M44 48v4" />
    </g>
  ),
};

export function PartIcon({ icon, size = 64 }: { icon: Icon; size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="part-icon" aria-hidden>
      {ICONS[icon]}
    </svg>
  );
}

/** Side view of a car with a pulsing marker on the zone. */
export function LocationMap({ zone, label }: { zone: Zone; label: string }) {
  const z = ZONES[zone];
  const all = zone === "wheel_all";
  return (
    <svg viewBox="0 0 400 180" className="loc-map" role="img" aria-label={label}>
      {/* body */}
      <path
        className="car-body"
        d="M24 132 C20 116 26 104 44 100 L92 94 C110 72 132 60 168 56 L250 54 C282 54 304 66 330 90 L362 96 C376 99 382 110 380 126 L378 138 L330 138 A30 30 0 0 0 270 138 L130 138 A30 30 0 0 0 70 138 Z"
      />
      <path className="car-glass" d="M118 92 C136 72 152 66 176 64 L208 64 L208 92 Z M218 64 L252 64 C276 66 294 76 312 92 L218 92 Z" />
      <rect className="car-bay" x="34" y="98" width="128" height="38" rx="8" />
      <circle className="car-wheel" cx="100" cy="140" r="24" />
      <circle className="car-wheel" cx="300" cy="140" r="24" />
      <circle className="car-hub" cx="100" cy="140" r="9" />
      <circle className="car-hub" cx="300" cy="140" r="9" />
      <path className="car-exhaust" d="M150 118 C160 130 170 138 190 140 L350 142" />
      <line className="car-ground" x1="8" y1="166" x2="392" y2="166" />
      {/* marker */}
      {(all ? [{ x: 100, y: 140 }, { x: 300, y: 140 }] : [z]).map((m, i) => (
        <g key={i}>
          <circle className="loc-pulse" cx={m.x} cy={m.y} r="14" />
          <circle className="loc-dot" cx={m.x} cy={m.y} r="6" />
        </g>
      ))}
    </svg>
  );
}

export type { Zone, Icon };
