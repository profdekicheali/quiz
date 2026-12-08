import { describe, expect, it } from "vitest";
import { parseBodyText, summarizeBody } from "../src/analysis/body";

describe("body text parser", () => {
  it("Arabic sentence with several panels", () => {
    const { map } = parseBodyText("الباب الأمامي الأيسر مبنتر، الكبوت مبدّل، والرفراف الخلفي الأيمن فيه معجون");
    expect(map).toEqual({ door_fl: "repainted", hood: "replaced", quarter_rr: "putty" });
  });
  it("Algerian darija", () => {
    const { map } = parseBodyText("الباب اللور يمين مبنتر و البارشوك القدام مبدل");
    expect(map.door_rr).toBe("repainted");
    expect(map.bumper_f).toBe("replaced");
  });
  it("French", () => {
    const { map } = parseBodyText("aile avant droite repeinte, capot mastic, pare-choc arrière rayé");
    expect(map).toEqual({ fender_fr: "repainted", hood: "putty", bumper_r: "scratch" });
  });
  it("state carried to the next panel, and both sides when side not given", () => {
    const { map } = parseBodyText("الأبواب الخلفية مبنترة، والصندوق");
    expect(map).toEqual({ door_rl: "repainted", door_rr: "repainted", trunk: "repainted" });
  });
  it("structural damage flags an accident", () => {
    const { map } = parseBodyText("السقف فيه معجون");
    const s = summarizeBody(map);
    expect(s.accident).toBe(true);
    expect(s.penalty).toBeGreaterThan(15);
  });
  it("whole car repainted", () => {
    const { map } = parseBodyText("السيارة مبنترة كاملة");
    expect(Object.values(map).every((v) => v === "repainted")).toBe(true);
    expect(Object.keys(map).length).toBe(15);
  });
});
