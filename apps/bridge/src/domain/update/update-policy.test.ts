import { describe, expect, it } from "vitest";
import { decideUpdateInstall } from "./update-policy";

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
