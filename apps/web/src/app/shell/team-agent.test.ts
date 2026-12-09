import { describe, expect, it } from "vitest";
import {
  afterOpenRequest,
  requestFromScene,
  sceneSelection,
  shownAgentId,
  type TeamAgent,
} from "./team-agent";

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

describe("shownAgentId : l'agent que le panneau d'équipe affiche réellement", () => {
  const agents = [{ id: "a1" }, { id: "a2" }];
  it("la liste n'affiche aucun agent", () => {
    expect(shownAgentId({ screen: "list", agentId: null }, agents)).toBeNull();
  });
  it("la fiche et la confirmation de renvoi affichent l'agent ouvert", () => {
    expect(shownAgentId({ screen: "sheet", agentId: "a2" }, agents)).toBe("a2");
    expect(shownAgentId({ screen: "dismiss", agentId: "a2" }, agents)).toBe("a2");
  });
  it("un agent qui n'existe plus n'est pas affiché", () => {
    expect(shownAgentId({ screen: "sheet", agentId: "zz" }, agents)).toBeNull();
  });
});

describe("sceneSelection : l'agent mis en évidence dans la scène", () => {
  it("suit l'agent affiché, qu'il vienne de la scène ou de la liste", () => {
    expect(sceneSelection("a2", true)).toBe("a2");
  });
  it("aucun anneau tiroir fermé, ni sans agent affiché", () => {
    expect(sceneSelection("a2", false)).toBeNull();
    expect(sceneSelection(null, true)).toBeNull();
  });
});
