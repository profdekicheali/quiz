/** Driver-reported symptoms and how strongly each points at a root cause (likelihood ratios). */
export interface Symptom {
  id: string;
  name: string;
  causes: Record<string, number>;
}

export const SYMPTOMS: Symptom[] = [
  { id: "rough_idle", name: "رجفة أو خشونة في الخمول", causes: { vacuum_leak: 1.8, spark_plug: 1.6, throttle_dirty: 2, egr_stuck_open: 2, ignition_coil: 1.5 } },
  { id: "hard_start", name: "صعوبة في التشغيل", causes: { fuel_pump_weak: 2, crank_cam_sensor: 2, battery_weak: 2.5, injector_leak: 1.5, ect_sensor: 1.5 } },
  { id: "hard_start_refuel", name: "صعوبة التشغيل بعد تعبئة البنزين مباشرة", causes: { evap_purge: 5 } },
  { id: "hesitation", name: "تقطيع أو تردد عند الضغط على البنزين", causes: { fuel_pump_weak: 2, maf_dirty: 2, ignition_coil: 2, tps: 1.8, fuel_filter: 1.8 } },
  { id: "power_loss", name: "ضعف في العزم والسحب", causes: { catalyst: 1.8, fuel_pump_weak: 2, timing_chain: 1.5, maf_dirty: 1.5, fuel_filter: 1.5 } },
  { id: "stalling", name: "انطفاء مفاجئ للمحرك", causes: { crank_cam_sensor: 2.5, throttle_dirty: 2, vacuum_leak: 1.5, fuel_pump_weak: 1.5 } },
  { id: "high_fuel", name: "استهلاك وقود أعلى من المعتاد", causes: { o2_upstream: 2, injector_leak: 2, thermostat: 2, ect_sensor: 1.8 } },
  { id: "black_smoke", name: "دخان أسود من العادم", causes: { injector_leak: 3, o2_upstream: 1.5 } },
  { id: "white_smoke", name: "دخان أبيض كثيف مستمر", causes: { overheating: 3, low_compression: 2 } },
  { id: "blue_smoke", name: "دخان أزرق (حرق زيت)", causes: { low_compression: 3, pcv: 2 } },
  { id: "rotten_egg", name: "رائحة بيض فاسد من العادم", causes: { catalyst: 3, injector_leak: 1.5 } },
  { id: "fuel_smell", name: "رائحة بنزين", causes: { evap_leak: 2.5, injector_leak: 2, evap_cap: 1.5 } },
  { id: "ticking", name: "طقطقة أو صوت سلسلة عند التشغيل", causes: { timing_chain: 2.5, vvt_solenoid: 2, exhaust_leak: 1.8 } },
  { id: "hissing", name: "صفير/هسهسة من المحرك", causes: { vacuum_leak: 4 } },
  { id: "overheat_gauge", name: "عداد الحرارة يرتفع", causes: { overheating: 4 } },
  { id: "heater_cold", name: "الدفاية لا تسخن جيدًا", causes: { thermostat: 3, overheating: 1.3 } },
  { id: "battery_light", name: "لمبة البطارية تضيء", causes: { alternator: 4, battery_weak: 1.5, wiring_ground: 1.5 } },
  { id: "dim_lights", name: "الأنوار تضعف / تذبذب الكهرباء", causes: { alternator: 3, battery_weak: 2, wiring_ground: 2 } },
  { id: "rough_shift", name: "نقلات قير عنيفة أو متأخرة", causes: { trans_fluid: 3, trans_solenoid: 2.5 } },
  { id: "abs_light", name: "لمبة ABS مضاءة", causes: { wheel_speed: 4 } },
  { id: "flashing_mil", name: "لمبة المحرك تومض", causes: { ignition_coil: 2, spark_plug: 2 } },
];
