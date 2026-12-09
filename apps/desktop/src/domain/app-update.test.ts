import { describe, expect, it } from "vitest";
import { decideUpdateRestart } from "./app-update";

describe("decideUpdateRestart : jamais de redémarrage pendant qu'un agent travaille (#81)", () => {
  it("aucun agent au travail : redémarrer", () => {
    expect(decideUpdateRestart(0)).toEqual({ kind: "restart" });
  });

  it("des agents travaillent : attendre, avec leur nombre", () => {
    expect(decideUpdateRestart(2)).toEqual({ kind: "wait", runningAgents: 2 });
  });

  it("nombre inconnu (l'hôte ne répond pas) : attendre, par prudence", () => {
    expect(decideUpdateRestart(null)).toEqual({ kind: "wait", runningAgents: null });
  });
});
