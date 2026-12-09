import { describe, expect, it } from "vitest";
import { afterOpenRequest, requestFromScene, type TeamAgent } from "./team-agent";

const current: TeamAgent = { id: "a1", name: "Rémi", nonce: 3 };

describe("afterOpenRequest", () => {
  it("garde l'agent ciblé (donc la clé du panneau) quand la demande est retenue par la garde", () => {
    expect(afterOpenRequest(current, false)).toBe(current);
  });
  it("l'oublie quand la demande est acceptée", () => {
    expect(afterOpenRequest(current, true)).toBeNull();
  });
});

describe("requestFromScene", () => {
  it("avertit sans rien changer quand la fiche ouverte a des modifications en attente", () => {
    expect(requestFromScene(current, { id: "a2", name: "Léa" }, true)).toEqual({ type: "warn" });
  });
  it("cible l'agent avec une clé toujours croissante", () => {
    expect(requestFromScene(current, { id: "a2", name: "Léa" }, false)).toEqual({
      type: "open",
      agent: { id: "a2", name: "Léa", nonce: 4 },
    });
    expect(requestFromScene(null, { id: "a2", name: "Léa" }, false)).toEqual({
      type: "open",
      agent: { id: "a2", name: "Léa", nonce: 1 },
    });
  });
});
