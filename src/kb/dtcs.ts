import { DIESEL_DTCS } from "./diesel";
/**
 * DTC knowledge base: Arabic description, severity, and the likelihood ratio each code
 * contributes to each root cause (how many times more likely the code is if that cause is present).
 */
export type Severity = "critical" | "high" | "medium" | "low";

export interface DtcInfo {
  code: string;
  desc: string;
  severity: Severity;
  causes: Record<string, number>;
  /** what the driver should know right now */
  drive?: string;
}

const LEAN = { vacuum_leak: 4, maf_dirty: 3, fuel_pump_weak: 2.5, fuel_filter: 1.8, injector_clogged: 1.6, pcv: 2, exhaust_leak: 1.5, o2_upstream: 1.3 };
const RICH = { injector_leak: 3.5, o2_upstream: 2, maf_dirty: 1.5, evap_purge: 2, ect_sensor: 1.6, map_sensor: 1.5 };
const MISFIRE_ONE = { ignition_coil: 4, spark_plug: 3.5, injector_clogged: 1.8, low_compression: 1.8, vacuum_leak: 1.2 };

const DB: DtcInfo[] = [
  { code: "P0100", desc: "خلل في دائرة حساس كتلة الهواء MAF", severity: "medium", causes: { maf_dirty: 3, wiring_ground: 3 } },
  { code: "P0101", desc: "قراءة حساس MAF خارج النطاق/الأداء", severity: "medium", causes: { maf_dirty: 5, vacuum_leak: 2.5, pcv: 1.5 } },
  { code: "P0102", desc: "إشارة حساس MAF منخفضة", severity: "medium", causes: { maf_dirty: 3, wiring_ground: 3 } },
  { code: "P0103", desc: "إشارة حساس MAF مرتفعة", severity: "medium", causes: { maf_dirty: 3, wiring_ground: 3 } },
  { code: "P0106", desc: "أداء حساس الضغط MAP/الضغط الجوي", severity: "medium", causes: { map_sensor: 5, vacuum_leak: 2 } },
  { code: "P0107", desc: "إشارة حساس MAP منخفضة", severity: "medium", causes: { map_sensor: 4, wiring_ground: 3 } },
  { code: "P0108", desc: "إشارة حساس MAP مرتفعة", severity: "medium", causes: { map_sensor: 4, wiring_ground: 3, vacuum_leak: 1.5 } },
  { code: "P0110", desc: "خلل في دائرة حساس حرارة الهواء IAT", severity: "low", causes: { iat_sensor: 5, wiring_ground: 2 } },
  { code: "P0113", desc: "إشارة حساس IAT مرتفعة (دائرة مفتوحة)", severity: "low", causes: { iat_sensor: 5, wiring_ground: 3 } },
  { code: "P0115", desc: "خلل في دائرة حساس حرارة المحرك ECT", severity: "medium", causes: { ect_sensor: 5, wiring_ground: 2 } },
  { code: "P0116", desc: "أداء حساس حرارة المحرك ECT", severity: "medium", causes: { ect_sensor: 4, thermostat: 2.5 } },
  { code: "P0117", desc: "إشارة حساس ECT منخفضة", severity: "medium", causes: { ect_sensor: 5, wiring_ground: 2 } },
  { code: "P0118", desc: "إشارة حساس ECT مرتفعة", severity: "medium", causes: { ect_sensor: 5, wiring_ground: 3 } },
  { code: "P0120", desc: "خلل في دائرة حساس الخانق TPS", severity: "high", causes: { tps: 5, wiring_ground: 2 } },
  { code: "P0121", desc: "أداء حساس الخانق TPS", severity: "high", causes: { tps: 5, throttle_dirty: 1.5 } },
  { code: "P0122", desc: "إشارة حساس الخانق منخفضة", severity: "high", causes: { tps: 5, wiring_ground: 2 } },
  { code: "P0123", desc: "إشارة حساس الخانق مرتفعة", severity: "high", causes: { tps: 5, wiring_ground: 2 } },
  { code: "P0125", desc: "حرارة المحرك غير كافية للتحكم بالوقود المغلق", severity: "low", causes: { thermostat: 5, ect_sensor: 2.5 } },
  { code: "P0128", desc: "حرارة سائل التبريد أقل من حرارة الثرموستات", severity: "low", causes: { thermostat: 7, ect_sensor: 2 } },
  { code: "P0130", desc: "دائرة حساس الأكسجين B1S1", severity: "medium", causes: { o2_upstream: 5, wiring_ground: 2, exhaust_leak: 1.5 } },
  { code: "P0131", desc: "جهد منخفض لحساس الأكسجين B1S1", severity: "medium", causes: { o2_upstream: 4, vacuum_leak: 1.5, exhaust_leak: 2 } },
  { code: "P0132", desc: "جهد مرتفع لحساس الأكسجين B1S1", severity: "medium", causes: { o2_upstream: 5, wiring_ground: 2 } },
  { code: "P0133", desc: "استجابة بطيئة لحساس الأكسجين B1S1", severity: "medium", causes: { o2_upstream: 6, exhaust_leak: 1.5 } },
  { code: "P0134", desc: "لا نشاط لحساس الأكسجين B1S1", severity: "medium", causes: { o2_upstream: 4, o2_heater: 2.5, wiring_ground: 2 } },
  { code: "P0135", desc: "خلل في سخان حساس الأكسجين B1S1", severity: "low", causes: { o2_heater: 7, wiring_ground: 2 } },
  { code: "P0136", desc: "دائرة حساس الأكسجين B1S2", severity: "low", causes: { o2_downstream: 5, wiring_ground: 2 } },
  { code: "P0137", desc: "جهد منخفض لحساس الأكسجين B1S2", severity: "low", causes: { o2_downstream: 4, exhaust_leak: 2 } },
  { code: "P0138", desc: "جهد مرتفع لحساس الأكسجين B1S2", severity: "low", causes: { o2_downstream: 5 } },
  { code: "P0139", desc: "استجابة بطيئة لحساس الأكسجين B1S2", severity: "low", causes: { o2_downstream: 6 } },
  { code: "P0141", desc: "خلل في سخان حساس الأكسجين B1S2", severity: "low", causes: { o2_heater: 7, wiring_ground: 2 } },
  { code: "P0150", desc: "دائرة حساس الأكسجين B2S1", severity: "medium", causes: { o2_upstream: 5, wiring_ground: 2 } },
  { code: "P0155", desc: "خلل في سخان حساس الأكسجين B2S1", severity: "low", causes: { o2_heater: 7, wiring_ground: 2 } },
  { code: "P0161", desc: "خلل في سخان حساس الأكسجين B2S2", severity: "low", causes: { o2_heater: 7, wiring_ground: 2 } },
  { code: "P0171", desc: "خليط فقير (هواء زائد) - بنك 1", severity: "medium", causes: LEAN },
  { code: "P0172", desc: "خليط غني (وقود زائد) - بنك 1", severity: "medium", causes: RICH },
  { code: "P0174", desc: "خليط فقير (هواء زائد) - بنك 2", severity: "medium", causes: LEAN },
  { code: "P0175", desc: "خليط غني (وقود زائد) - بنك 2", severity: "medium", causes: RICH },
  { code: "P0190", desc: "دائرة حساس ضغط الوقود في الريل", severity: "high", causes: { fuel_pump_weak: 2, wiring_ground: 3 } },
  { code: "P0191", desc: "أداء حساس ضغط الوقود في الريل", severity: "high", causes: { fuel_pump_weak: 3, fuel_filter: 2 } },
  { code: "P0217", desc: "ارتفاع حرارة المحرك بشكل خطير", severity: "critical", causes: { overheating: 8, ect_sensor: 1.5 }, drive: "أوقف السيارة فورًا وأطفئ المحرك لتجنب تلف جوان الرأس." },
  { code: "P0218", desc: "ارتفاع حرارة ناقل الحركة", severity: "critical", causes: { trans_fluid: 5 }, drive: "توقف واترك ناقل الحركة يبرد." },
  { code: "P0219", desc: "تجاوز دورات المحرك الحد الأقصى", severity: "high", causes: { trans_solenoid: 1.5 } },
  { code: "P0230", desc: "دائرة ريليه مضخة الوقود", severity: "high", causes: { fuel_pump_weak: 3, wiring_ground: 3 } },
  { code: "P0261", desc: "دائرة البخاخ 1 منخفضة", severity: "high", causes: { injector_clogged: 2, wiring_ground: 4 } },
  { code: "P0300", desc: "احتراق ناقص عشوائي في عدة أسطوانات", severity: "high",
    causes: { vacuum_leak: 2.5, spark_plug: 2.5, ignition_coil: 1.5, fuel_pump_weak: 2, maf_dirty: 1.8, egr_stuck_open: 1.8, timing_chain: 1.6, low_compression: 1.3 },
    drive: "إذا كانت لمبة المحرك تومض: خفف السرعة وتجنب الحمل العالي، فالبنزين غير المحترق يتلف المحفز." },
  { code: "P0325", desc: "دائرة حساس الطرق Knock - بنك 1", severity: "medium", causes: { knock_sensor: 6, wiring_ground: 2 } },
  { code: "P0327", desc: "إشارة حساس الطرق منخفضة", severity: "medium", causes: { knock_sensor: 6, wiring_ground: 2 } },
  { code: "P0332", desc: "إشارة حساس الطرق بنك 2 منخفضة", severity: "medium", causes: { knock_sensor: 6, wiring_ground: 2 } },
  { code: "P0335", desc: "دائرة حساس عمود الكرنك", severity: "high", causes: { crank_cam_sensor: 7, wiring_ground: 2 }, drive: "قد ينطفئ المحرك أثناء القيادة؛ تجنب الطرق السريعة." },
  { code: "P0336", desc: "أداء حساس عمود الكرنك", severity: "high", causes: { crank_cam_sensor: 5, timing_chain: 1.5 } },
  { code: "P0340", desc: "دائرة حساس عمود الكامات", severity: "high", causes: { crank_cam_sensor: 6, timing_chain: 1.6, wiring_ground: 2 } },
  { code: "P0341", desc: "أداء حساس عمود الكامات", severity: "high", causes: { crank_cam_sensor: 4, timing_chain: 2.5 } },
  { code: "P0351", desc: "دائرة كويل الإشعال A", severity: "high", causes: { ignition_coil: 6, wiring_ground: 2 } },
  { code: "P0352", desc: "دائرة كويل الإشعال B", severity: "high", causes: { ignition_coil: 6, wiring_ground: 2 } },
  { code: "P0353", desc: "دائرة كويل الإشعال C", severity: "high", causes: { ignition_coil: 6, wiring_ground: 2 } },
  { code: "P0354", desc: "دائرة كويل الإشعال D", severity: "high", causes: { ignition_coil: 6, wiring_ground: 2 } },
  { code: "P0400", desc: "خلل في تدفق EGR", severity: "medium", causes: { egr_clogged: 4, egr_stuck_open: 2 } },
  { code: "P0401", desc: "تدفق EGR غير كافٍ", severity: "medium", causes: { egr_clogged: 6 } },
  { code: "P0402", desc: "تدفق EGR زائد", severity: "medium", causes: { egr_stuck_open: 6 } },
  { code: "P0420", desc: "كفاءة المحفز أقل من الحد - بنك 1", severity: "medium", causes: { catalyst: 5, o2_downstream: 2, o2_upstream: 1.5, exhaust_leak: 1.8 } },
  { code: "P0430", desc: "كفاءة المحفز أقل من الحد - بنك 2", severity: "medium", causes: { catalyst: 5, o2_downstream: 2, o2_upstream: 1.5, exhaust_leak: 1.8 } },
  { code: "P0440", desc: "خلل في نظام التحكم بأبخرة الوقود EVAP", severity: "low", causes: { evap_leak: 3, evap_cap: 2.5 } },
  { code: "P0441", desc: "تدفق تطهير EVAP غير صحيح", severity: "low", causes: { evap_purge: 5, evap_leak: 1.5 } },
  { code: "P0442", desc: "تسريب صغير في نظام EVAP", severity: "low", causes: { evap_leak: 4, evap_cap: 3 } },
  { code: "P0446", desc: "دائرة صمام تهوية EVAP", severity: "low", causes: { evap_leak: 4 } },
  { code: "P0455", desc: "تسريب كبير في نظام EVAP", severity: "low", causes: { evap_cap: 6, evap_leak: 3 } },
  { code: "P0456", desc: "تسريب صغير جدًا في نظام EVAP", severity: "low", causes: { evap_cap: 4, evap_leak: 4 } },
  { code: "P0496", desc: "تدفق EVAP أثناء عدم التطهير", severity: "low", causes: { evap_purge: 7 } },
  { code: "P0500", desc: "خلل حساس سرعة السيارة VSS", severity: "medium", causes: { vss: 5, wheel_speed: 2.5 } },
  { code: "P0505", desc: "خلل في نظام التحكم بالخمول", severity: "medium", causes: { throttle_dirty: 5, vacuum_leak: 2 } },
  { code: "P0506", desc: "دورات الخمول أقل من المتوقع", severity: "low", causes: { throttle_dirty: 5, pcv: 1.3 } },
  { code: "P0507", desc: "دورات الخمول أعلى من المتوقع", severity: "low", causes: { vacuum_leak: 4, throttle_dirty: 3 } },
  { code: "P0520", desc: "دائرة حساس ضغط الزيت", severity: "high", causes: { oil_sensor: 4, wiring_ground: 3 }, drive: "تحقق من مستوى الزيت قبل القيادة." },
  { code: "P0521", desc: "أداء حساس ضغط الزيت", severity: "high", causes: { oil_sensor: 3, oil_level_low: 2, oil_pump: 2 }, drive: "افحص مستوى الزيت قبل القيادة." },
  { code: "P0522", desc: "إشارة ضغط الزيت منخفضة", severity: "high", causes: { oil_sensor: 3, oil_level_low: 2.5, oil_pump: 2, wiring_ground: 2 }, drive: "افحص مستوى الزيت قبل القيادة." },
  { code: "P0523", desc: "إشارة ضغط الزيت مرتفعة", severity: "medium", causes: { oil_sensor: 5, wiring_ground: 2 } },
  { code: "P0524", desc: "ضغط زيت المحرك منخفض جدًا", severity: "critical", causes: { oil_level_low: 4, oil_pump: 3, oil_sensor: 2 }, drive: "أوقف المحرك فورًا وافحص مستوى الزيت. القيادة بضغط زيت منخفض تدمر المحرك." },
  { code: "P250A", desc: "دائرة حساس مستوى الزيت", severity: "medium", causes: { oil_sensor: 5, wiring_ground: 2 } },
  { code: "P250F", desc: "مستوى زيت المحرك منخفض جدًا", severity: "high", causes: { oil_level_low: 7 }, drive: "أضف الزيت قبل القيادة وابحث عن السبب (تسريب أو استهلاك)." },
  { code: "P0196", desc: "أداء حساس حرارة الزيت", severity: "low", causes: { oil_sensor: 4 } },
  { code: "P0197", desc: "إشارة حساس حرارة الزيت منخفضة", severity: "low", causes: { oil_sensor: 4, wiring_ground: 2 } },
  { code: "P0198", desc: "إشارة حساس حرارة الزيت مرتفعة", severity: "low", causes: { oil_sensor: 4, wiring_ground: 2 } },
  { code: "P0298", desc: "حرارة زيت المحرك مرتفعة جدًا", severity: "high", causes: { overheating: 3, oil_level_low: 2.5 }, drive: "خفف الحمل وافحص مستوى الزيت والتبريد." },
  { code: "P06DD", desc: "صمام التحكم بضغط الزيت عالق مغلقًا", severity: "high", causes: { oil_pump: 4, wiring_ground: 2 } },
  { code: "P06DE", desc: "صمام التحكم بضغط الزيت عالق مفتوحًا", severity: "high", causes: { oil_pump: 4, wiring_ground: 2 } },
  { code: "P0562", desc: "جهد النظام منخفض", severity: "medium", causes: { alternator: 5, battery_weak: 4, wiring_ground: 2 } },
  { code: "P0563", desc: "جهد النظام مرتفع", severity: "medium", causes: { alternator: 7 } },
  { code: "P0600", desc: "خلل في رابط الاتصال التسلسلي للوحدة", severity: "high", causes: { ecu: 4, can_wiring: 3 } },
  { code: "P0601", desc: "خطأ في ذاكرة وحدة التحكم", severity: "high", causes: { ecu: 8 } },
  { code: "P0606", desc: "خلل في معالج وحدة التحكم", severity: "high", causes: { ecu: 6, battery_weak: 1.5, wiring_ground: 2 } },
  { code: "P0700", desc: "يوجد عطل في نظام ناقل الحركة (اقرأ وحدة TCM)", severity: "high", causes: { trans_solenoid: 3, trans_fluid: 2.5 } },
  { code: "P0715", desc: "حساس سرعة الدخول/التوربين لناقل الحركة", severity: "high", causes: { trans_solenoid: 3, wiring_ground: 2 } },
  { code: "P0720", desc: "حساس سرعة الخرج لناقل الحركة", severity: "high", causes: { vss: 3, trans_solenoid: 2 } },
  { code: "P0730", desc: "نسبة غيار غير صحيحة", severity: "high", causes: { trans_fluid: 4, trans_solenoid: 3 } },
  { code: "P0740", desc: "خلل في دائرة قابض محول العزم TCC", severity: "high", causes: { trans_solenoid: 4, trans_fluid: 2 } },
  { code: "P0741", desc: "أداء قابض محول العزم أو عالق مفتوح", severity: "high", causes: { trans_fluid: 3, trans_solenoid: 3 } },
  { code: "P0750", desc: "سولينويد ناقل الحركة A", severity: "high", causes: { trans_solenoid: 6 } },
  { code: "P0755", desc: "سولينويد ناقل الحركة B", severity: "high", causes: { trans_solenoid: 6 } },
  { code: "P0011", desc: "توقيت الكامة A متقدم أكثر من اللازم - بنك 1", severity: "high", causes: { vvt_solenoid: 5, timing_chain: 3 } },
  { code: "P0012", desc: "توقيت الكامة A متأخر أكثر من اللازم - بنك 1", severity: "high", causes: { vvt_solenoid: 5, timing_chain: 3 } },
  { code: "P0014", desc: "توقيت الكامة B متقدم أكثر من اللازم - بنك 1", severity: "high", causes: { vvt_solenoid: 5, timing_chain: 3 } },
  { code: "P0016", desc: "عدم تطابق الكرنك والكامة - بنك 1 حساس A", severity: "high", causes: { timing_chain: 6, vvt_solenoid: 2.5, crank_cam_sensor: 2 }, drive: "تجنب الدورات العالية: انحراف التوقيت قد يسبب تلفًا ميكانيكيًا." },
  { code: "P0017", desc: "عدم تطابق الكرنك والكامة - بنك 1 حساس B", severity: "high", causes: { timing_chain: 6, vvt_solenoid: 2.5, crank_cam_sensor: 2 } },
  { code: "P0018", desc: "عدم تطابق الكرنك والكامة - بنك 2", severity: "high", causes: { timing_chain: 6, vvt_solenoid: 2.5 } },
  { code: "P0010", desc: "دائرة مشغل الكامة A - بنك 1", severity: "medium", causes: { vvt_solenoid: 6, wiring_ground: 2 } },
  { code: "P0030", desc: "دائرة سخان حساس الأكسجين B1S1", severity: "low", causes: { o2_heater: 7 } },
  { code: "P0036", desc: "دائرة سخان حساس الأكسجين B1S2", severity: "low", causes: { o2_heater: 7 } },
  { code: "P0068", desc: "عدم تطابق MAP/MAF مع وضع الخانق", severity: "medium", causes: { vacuum_leak: 4, maf_dirty: 3, map_sensor: 2 } },
  { code: "P0087", desc: "ضغط الوقود في الريل منخفض", severity: "high", causes: { fuel_pump_weak: 6, fuel_filter: 3 } },
  { code: "P0088", desc: "ضغط الوقود في الريل مرتفع", severity: "high", causes: { injector_leak: 2 } },
  { code: "P0089", desc: "أداء منظم ضغط الوقود", severity: "high", causes: { fuel_pump_weak: 3 } },
  { code: "P0299", desc: "ضغط التيربو أقل من المطلوب", severity: "medium", causes: { vacuum_leak: 3 } },
  { code: "P2096", desc: "تصحيح الوقود بعد المحفز: فقير جدًا - بنك 1", severity: "low", causes: { exhaust_leak: 4, o2_downstream: 2, vacuum_leak: 1.5 } },
  { code: "P2097", desc: "تصحيح الوقود بعد المحفز: غني جدًا - بنك 1", severity: "low", causes: { catalyst: 2.5, o2_downstream: 2.5, injector_leak: 1.5 } },
  { code: "P2135", desc: "عدم تطابق حساسي الخانق/الدواسة A/B", severity: "high", causes: { tps: 6, wiring_ground: 2 }, drive: "قد تدخل السيارة في وضع الطوارئ (Limp mode)." },
  { code: "P2138", desc: "عدم تطابق حساسي دواسة الوقود D/E", severity: "high", causes: { tps: 6, wiring_ground: 2 } },
  { code: "P2187", desc: "النظام فقير في الخمول - بنك 1", severity: "medium", causes: { vacuum_leak: 6, pcv: 3, maf_dirty: 1.5 } },
  { code: "P2188", desc: "النظام غني في الخمول - بنك 1", severity: "medium", causes: { injector_leak: 3, evap_purge: 3 } },
  { code: "P2195", desc: "حساس الأكسجين B1S1 عالق على فقير", severity: "medium", causes: { o2_upstream: 4, vacuum_leak: 2, exhaust_leak: 2 } },
  { code: "P2270", desc: "حساس الأكسجين B1S2 عالق على فقير", severity: "low", causes: { o2_downstream: 4, exhaust_leak: 3 } },
  { code: "P2A00", desc: "أداء دائرة حساس الأكسجين B1S1", severity: "medium", causes: { o2_upstream: 5, exhaust_leak: 1.5 } },
  { code: "U0100", desc: "فقدان الاتصال مع وحدة المحرك ECM/PCM", severity: "high", causes: { can_wiring: 5, battery_weak: 2.5, ecu: 2 } },
  { code: "U0101", desc: "فقدان الاتصال مع وحدة ناقل الحركة TCM", severity: "high", causes: { can_wiring: 5, battery_weak: 2.5 } },
  { code: "U0121", desc: "فقدان الاتصال مع وحدة ABS", severity: "medium", causes: { can_wiring: 5, battery_weak: 2.5 } },
  { code: "U0140", desc: "فقدان الاتصال مع وحدة الجسم BCM", severity: "medium", causes: { can_wiring: 5, battery_weak: 2.5 } },
  { code: "U0155", desc: "فقدان الاتصال مع لوحة العدادات", severity: "medium", causes: { can_wiring: 5, battery_weak: 2.5 } },
  { code: "U0073", desc: "توقف ناقل الاتصال CAN A", severity: "high", causes: { can_wiring: 6, battery_weak: 2 } },
  { code: "C0035", desc: "دائرة حساس سرعة العجلة الأمامية اليسرى", severity: "medium", causes: { wheel_speed: 7 } },
  { code: "C0040", desc: "دائرة حساس سرعة العجلة الأمامية اليمنى", severity: "medium", causes: { wheel_speed: 7 } },
  { code: "C0045", desc: "دائرة حساس سرعة العجلة الخلفية اليسرى", severity: "medium", causes: { wheel_speed: 7 } },
  { code: "C0050", desc: "دائرة حساس سرعة العجلة الخلفية اليمنى", severity: "medium", causes: { wheel_speed: 7 } },
  { code: "B1000", desc: "خلل داخلي في وحدة تحكم الجسم", severity: "low", causes: { ecu: 3, battery_weak: 2 } },
];

for (let cyl = 1; cyl <= 12; cyl++) {
  DB.push({
    code: `P03${cyl.toString().padStart(2, "0")}`,
    desc: `احتراق ناقص في الأسطوانة ${cyl}`,
    severity: "high",
    causes: MISFIRE_ONE,
    drive: "خفف الحمل؛ الاحتراق الناقص المستمر يتلف المحفز.",
  });
}

const MAP = new Map(DB.map((d) => [d.code, d]));

const GENERIC: { re: RegExp; desc: string; severity: Severity; causes: Record<string, number> }[] = [
  { re: /^P0[0-1]/, desc: "قياس الوقود والهواء", severity: "medium", causes: { wiring_ground: 1.5 } },
  { re: /^P02/, desc: "قياس الوقود والهواء (دائرة البخاخات)", severity: "medium", causes: { injector_clogged: 1.5, wiring_ground: 2 } },
  { re: /^P03/, desc: "نظام الإشعال أو الاحتراق الناقص", severity: "high", causes: { ignition_coil: 1.5, spark_plug: 1.5 } },
  { re: /^P04/, desc: "أنظمة التحكم بالانبعاثات", severity: "low", causes: {} },
  { re: /^P05/, desc: "التحكم بالسرعة والخمول ومدخلات مساعدة", severity: "medium", causes: {} },
  { re: /^P06/, desc: "وحدة التحكم والمخرجات المساعدة", severity: "medium", causes: { ecu: 1.5 } },
  { re: /^P0[7-9]/, desc: "ناقل الحركة", severity: "high", causes: { trans_solenoid: 2, trans_fluid: 1.5 } },
  { re: /^P1|^P3/, desc: "كود خاص بالشركة المصنعة (محرك/ناقل حركة)", severity: "medium", causes: {} },
  { re: /^P2/, desc: "محرك وناقل حركة (كود عام موسع)", severity: "medium", causes: {} },
  { re: /^C/, desc: "الشاصي (فرامل/تعليق/توجيه)", severity: "medium", causes: { wheel_speed: 1.5 } },
  { re: /^B/, desc: "الجسم (إيرباج/مكيف/أقفال)", severity: "low", causes: {} },
  { re: /^U/, desc: "شبكة الاتصال بين الوحدات", severity: "medium", causes: { can_wiring: 3, battery_weak: 2 } },
];

const DIESEL_MAP = new Map(DIESEL_DTCS.map((d) => [d.code, d]));

export function lookupDtc(code: string, fuel: "gasoline" | "diesel" = "gasoline"): DtcInfo {
  const base = code.slice(0, 5);
  const hit = (fuel === "diesel" ? DIESEL_MAP.get(base) : undefined) ?? MAP.get(base);
  if (hit) return hit;
  const g = GENERIC.find((x) => x.re.test(code));
  return {
    code,
    desc: g ? `كود غير مفصل في القاعدة - فئة: ${g.desc}` : "كود غير معروف",
    severity: g?.severity ?? "medium",
    causes: g?.causes ?? {},
  };
}

export const SEVERITY_NAMES: Record<Severity, string> = {
  critical: "حرج - توقف",
  high: "عالي",
  medium: "متوسط",
  low: "منخفض",
};
