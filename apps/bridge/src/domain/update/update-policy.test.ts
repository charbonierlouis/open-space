import { describe, expect, it } from "vitest";
import { BRIDGE_UPDATE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { decideUpdateInstall, supportsBridgeUpdate } from "./update-policy";

describe("decideUpdateInstall", () => {
  it("aucun agent : on peut y aller", () => {
    expect(decideUpdateInstall(0, false)).toEqual({ kind: "proceed" });
  });

  it("des agents travaillent sans force : occupé, avec leur nombre", () => {
    expect(decideUpdateInstall(2, false)).toEqual({ kind: "busy", runningAgents: 2 });
  });

  it("des agents travaillent mais force : on y va (ils seront interrompus)", () => {
    expect(decideUpdateInstall(2, true)).toEqual({ kind: "proceed" });
  });
});

describe("supportsBridgeUpdate", () => {
  it("vrai à partir de la version d'introduction de bridge.update, faux avant", () => {
    expect(supportsBridgeUpdate(BRIDGE_UPDATE_PROTOCOL_VERSION - 1)).toBe(false);
    expect(supportsBridgeUpdate(BRIDGE_UPDATE_PROTOCOL_VERSION)).toBe(true);
    expect(supportsBridgeUpdate(BRIDGE_UPDATE_PROTOCOL_VERSION + 1)).toBe(true);
  });
});
