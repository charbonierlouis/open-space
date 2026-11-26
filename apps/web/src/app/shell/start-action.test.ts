import { describe, expect, it } from "vitest";
import { startAction } from "./start-action";

describe("startAction (bouton final du guide de connexion)", () => {
  it("équipe vide : ouvre la Boutique, « Embaucher mon équipe »", () => {
    expect(startAction({ status: "ready", agentsByOffice: { a: [], b: [] } })).toEqual({
      label: "Embaucher mon équipe",
      action: { type: "open", panel: "shop" },
    });
    expect(startAction({ status: "ready", agentsByOffice: {} }).action).toEqual({
      type: "open",
      panel: "shop",
    });
  });

  it("au moins un agent : ferme, « Commencer »", () => {
    const agent = { id: "1" } as never;
    expect(startAction({ status: "ready", agentsByOffice: { a: [], b: [agent] } })).toEqual({
      label: "Commencer",
      action: { type: "close" },
    });
  });

  it.each(["loading", "unavailable"] as const)(
    "équipe inconnue (%s) : ne pas deviner, ferme",
    (status) => {
      expect(startAction({ status, agentsByOffice: {} })).toEqual({
        label: "Commencer",
        action: { type: "close" },
      });
    },
  );
});
