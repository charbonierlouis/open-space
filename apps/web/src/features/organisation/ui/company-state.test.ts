import { describe, expect, it } from "vitest";
import { err, ok } from "../domain/result";
import { companyReducer, INITIAL_COMPANY_STATE, rendersApp } from "./company-state";

const company = {
  id: "c1",
  name: "Studio Louis",
  claimedLegacy: false,
  ceoAutoAssign: false,
  maxConcurrentAgents: 3,
};

describe("companyReducer", () => {
  it("démarre en chargement : l'application n'est pas encore montrée", () => {
    expect(INITIAL_COMPANY_STATE).toEqual({ status: "loading" });
    expect(rendersApp(INITIAL_COMPANY_STATE)).toBe(false);
  });

  it("entreprise lue : prête, avec l'annonce éventuelle", () => {
    const state = companyReducer(INITIAL_COMPANY_STATE, {
      type: "loaded",
      result: ok({ company, welcome: "created" }),
    });
    expect(state).toEqual({ status: "ready", company, welcome: "created" });
    expect(rendersApp(state)).toBe(true);
  });

  it("session absente : retour à la connexion, aucune donnée montrée", () => {
    const state = companyReducer(INITIAL_COMPANY_STATE, {
      type: "loaded",
      result: err({ kind: "unauthenticated" }),
    });
    expect(state).toEqual({ status: "signed-out" });
    expect(rendersApp(state)).toBe(false);
  });

  it("API indisponible : l'application se montre (elle affiche sa propre indisponibilité)", () => {
    const state = companyReducer(INITIAL_COMPANY_STATE, {
      type: "loaded",
      result: err({ kind: "unavailable" }),
    });
    expect(state).toEqual({ status: "unavailable" });
    expect(rendersApp(state)).toBe(true);
  });

  it("renommage : le nom change, l'annonce reste", () => {
    const ready = { status: "ready", company, welcome: "created" } as const;
    const state = companyReducer(ready, {
      type: "renamed",
      company: { ...company, name: "Autre" },
    });
    expect(state).toEqual({
      status: "ready",
      company: { ...company, name: "Autre" },
      welcome: "created",
    });
  });

  it("réglage modifié : l'entreprise est remplacée, l'annonce reste", () => {
    const ready = { status: "ready", company, welcome: "created" } as const;
    expect(
      companyReducer(ready, { type: "updated", company: { ...company, ceoAutoAssign: true } }),
    ).toEqual({
      status: "ready",
      company: { ...company, ceoAutoAssign: true },
      welcome: "created",
    });
    expect(companyReducer({ status: "unavailable" }, { type: "updated", company })).toEqual({
      status: "unavailable",
    });
  });

  it("annonce acquittée : la fenêtre disparaît", () => {
    const ready = { status: "ready", company, welcome: "claimed_legacy" } as const;
    expect(companyReducer(ready, { type: "welcome-acknowledged" })).toEqual({
      status: "ready",
      company,
      welcome: null,
    });
  });

  it("ignore renommage et acquittement hors état prêt", () => {
    expect(companyReducer(INITIAL_COMPANY_STATE, { type: "welcome-acknowledged" })).toEqual(
      INITIAL_COMPANY_STATE,
    );
    expect(companyReducer({ status: "unavailable" }, { type: "renamed", company })).toEqual({
      status: "unavailable",
    });
  });
});
