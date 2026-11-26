import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import {
  INITIAL_TEAM_SCREEN,
  teamScreenReducer,
  vanishedAgentEvent,
  type TeamScreenState,
} from "./team-screen";

const sheet: TeamScreenState = {
  screen: "sheet",
  agentId: "ada",
  agentName: "Ada",
  notice: null,
};

describe("teamScreenReducer : liste, fiche, confirmation", () => {
  it("démarre sur la liste, sans message", () => {
    expect(INITIAL_TEAM_SCREEN).toEqual({
      screen: "list",
      agentId: null,
      agentName: null,
      notice: null,
    });
  });

  it("ouvre la fiche d'un agent et efface le message", () => {
    const state = teamScreenReducer(
      { ...INITIAL_TEAM_SCREEN, notice: "Bob a quitté le Studio." },
      { type: "open-agent", agentId: "ada", agentName: "Ada" },
    );
    expect(state).toEqual(sheet);
  });

  it("retour à la liste en gardant l'agent (le focus revient à sa ligne)", () => {
    expect(teamScreenReducer(sheet, { type: "back" })).toEqual({ ...sheet, screen: "list" });
  });

  it("demande la confirmation du renvoi depuis la fiche, l'annule vers la fiche", () => {
    const confirming = teamScreenReducer(sheet, { type: "ask-dismiss" });
    expect(confirming.screen).toBe("dismiss");
    expect(teamScreenReducer(confirming, { type: "back" })).toEqual(sheet);
  });

  it("ne demande le renvoi que depuis une fiche", () => {
    expect(teamScreenReducer(INITIAL_TEAM_SCREEN, { type: "ask-dismiss" })).toBe(
      INITIAL_TEAM_SCREEN,
    );
  });

  it("après le renvoi : liste, plus d'agent, message", () => {
    const confirming = teamScreenReducer(sheet, { type: "ask-dismiss" });
    expect(
      teamScreenReducer(confirming, { type: "dismissed", message: "Ada a quitté le Studio Web." }),
    ).toEqual({
      screen: "list",
      agentId: null,
      agentName: null,
      notice: "Ada a quitté le Studio Web.",
    });
  });

  it("agent disparu (autre onglet) : liste et message", () => {
    expect(teamScreenReducer(sheet, { type: "vanished", message: "Ada n'est plus là." })).toEqual({
      screen: "list",
      agentId: null,
      agentName: null,
      notice: "Ada n'est plus là.",
    });
  });
});

describe("vanishedAgentEvent : la fiche ouverte sur un agent qui n'existe plus", () => {
  const ada = agentFixture({ id: "ada", name: "Ada" });

  it("rien sur la liste, ni tant que l'agent existe", () => {
    expect(vanishedAgentEvent(INITIAL_TEAM_SCREEN, [], true)).toBeNull();
    expect(vanishedAgentEvent(sheet, [ada], true)).toBeNull();
  });

  it("événement « vanished » avec un message en français quand l'agent a disparu", () => {
    expect(vanishedAgentEvent(sheet, [], true)).toEqual({
      type: "vanished",
      message:
        "Ada n'est plus dans l'équipe : renvoyé depuis un autre onglet. La liste est à jour.",
    });
    const confirming = teamScreenReducer(sheet, { type: "ask-dismiss" });
    expect(vanishedAgentEvent(confirming, [], true)?.type).toBe("vanished");
  });

  it("rien quand les données ne sont pas prêtes (chargement, panne) : l'absence ne prouve rien", () => {
    expect(vanishedAgentEvent(sheet, [], false)).toBeNull();
  });
});
