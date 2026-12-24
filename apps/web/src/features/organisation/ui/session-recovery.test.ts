import { describe, expect, it } from "vitest";
import type { CompanyApiFailure } from "../application/company-api";
import type { LoadedCompany } from "../application/load-company";
import { err, ok, type Result } from "../domain/result";
import { companyReducer, INITIAL_COMPANY_STATE, rendersApp } from "./company-state";
import type { RedirectMarker } from "../application/ports";
import { loadWithSessionRecovery } from "./session-recovery";

const company = {
  id: "c1",
  name: "Studio",
  claimedLegacy: false,
  ceoAutoAssign: false,
  maxConcurrentAgents: 3,
};
const loaded: Result<LoadedCompany, CompanyApiFailure> = ok({ company, welcome: null });
const unauthenticated: Result<LoadedCompany, CompanyApiFailure> = err({ kind: "unauthenticated" });
const unavailable: Result<LoadedCompany, CompanyApiFailure> = err({ kind: "unavailable" });

class FakeMarker implements RedirectMarker {
  constructor(public present = false) {}
  has = () => this.present;
  set = () => {
    this.present = true;
  };
  clear = () => {
    this.present = false;
  };
}

function setup(
  results: Result<LoadedCompany, CompanyApiFailure>[],
  clerk = true,
  marker = new FakeMarker(),
) {
  const waits: number[] = [];
  let calls = 0;
  const run = () =>
    loadWithSessionRecovery(async () => results[Math.min(calls++, results.length - 1)]!, {
      clerk,
      marker,
      wait: async (ms) => {
        waits.push(ms);
      },
    });
  return { run, marker, waits, calls: () => calls };
}

describe("loadWithSessionRecovery : 401 de /api/company avec une session Clerk active", () => {
  it("succès direct : l'entreprise, aucune attente, marqueur effacé", async () => {
    const t = setup([loaded], true, new FakeMarker(true));
    expect(await t.run()).toEqual({ kind: "done", result: loaded });
    expect(t.waits).toEqual([]);
    expect(t.marker.present).toBe(false);
  });

  it("401 puis succès au second essai (jeton pas encore prêt) : pas de redirection", async () => {
    const t = setup([unauthenticated, loaded]);
    expect(await t.run()).toEqual({ kind: "done", result: loaded });
    expect(t.waits).toHaveLength(1);
    expect(t.calls()).toBe(2);
    expect(t.marker.present).toBe(false);
  });

  it("401 persistant : redirige vers la connexion et pose le marqueur anti-boucle", async () => {
    const t = setup([unauthenticated, unauthenticated]);
    expect(await t.run()).toEqual({ kind: "redirect" });
    expect(t.calls()).toBe(2);
    expect(t.marker.present).toBe(true);
  });

  it("401 persistant alors que le marqueur existe déjà : message « Session invalide », aucune redirection", async () => {
    const t = setup([unauthenticated, unauthenticated], true, new FakeMarker(true));
    expect(await t.run()).toEqual({ kind: "session-invalid" });
    expect(t.marker.present).toBe(true);
  });

  it("une erreur autre que 401 n'est ni réessayée ni redirigée", async () => {
    const t = setup([unavailable]);
    expect(await t.run()).toEqual({ kind: "done", result: unavailable });
    expect(t.calls()).toBe(1);
  });

  it("sans Clerk (développement, non configuré) : 401 redirigé tout de suite, sans nouvel essai ni marqueur", async () => {
    const t = setup([unauthenticated], false);
    expect(await t.run()).toEqual({ kind: "redirect" });
    expect(t.calls()).toBe(1);
    expect(t.marker.present).toBe(false);
  });
});

describe("companyReducer : session invalide", () => {
  it("n'affiche aucune donnée et se distingue de la déconnexion", () => {
    const state = companyReducer(INITIAL_COMPANY_STATE, { type: "session-invalid" });
    expect(state).toEqual({ status: "session-invalid" });
    expect(rendersApp(state)).toBe(false);
  });
});
