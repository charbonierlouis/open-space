import { describe, expect, it } from "vitest";
import { CeoAutoAssignSetting } from "./ceo-auto-assign-setting";

describe("CeoAutoAssignSetting : le réglage lu au moment de la décision", () => {
  it("est désactivé par défaut, puis suit la dernière valeur connue", () => {
    const setting = new CeoAutoAssignSetting();
    expect(setting.enabled()).toBe(false);
    setting.update(true);
    expect(setting.enabled()).toBe(true);
    setting.update(false);
    expect(setting.enabled()).toBe(false);
  });
});
