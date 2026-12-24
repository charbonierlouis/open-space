import { describe, expect, it } from "vitest";
import { FakeCompanyApi } from "../../../testing/fake-company-api";
import { InMemoryWelcomeMemory } from "../../../testing/in-memory-welcome-memory";
import { err, ok } from "../domain/result";
import type { CompanyOutcome } from "./company-api";
import { LoadCompany } from "./load-company";

function world(outcome: CompanyOutcome = "existing") {
  const api = new FakeCompanyApi();
  api.access = ok({
    company: {
      id: "company-1",
      name: "Studio Louis",
      claimedLegacy: outcome === "claimed_legacy",
      ceoAutoAssign: false,
      maxConcurrentAgents: 3,
    },
    outcome,
  });
  const memory = new InMemoryWelcomeMemory();
  return { api, memory, load: new LoadCompany(api, memory) };
}

describe("LoadCompany : retrouver son entreprise au chargement", () => {
  it("lit l'entreprise de la session et la renvoie", async () => {
    const { load, api } = world("existing");
    const result = await load.execute();
    expect(api.calls).toEqual(["current"]);
    expect(result).toEqual({
      ok: true,
      value: {
        company: {
          id: "company-1",
          name: "Studio Louis",
          claimedLegacy: false,
          ceoAutoAssign: false,
          maxConcurrentAgents: 3,
        },
        welcome: null,
      },
    });
  });

  it("première connexion : une entreprise vide vient d'être créée, la fenêtre d'accueil s'ouvre", async () => {
    const { load } = world("created");
    const result = await load.execute();
    expect(result.ok && result.value.welcome).toBe("created");
  });

  it("première connexion avec des données d'avant les comptes : l'accueil le dit", async () => {
    const { load } = world("claimed_legacy");
    const result = await load.execute();
    expect(result.ok && result.value.welcome).toBe("claimed_legacy");
  });

  it("n'annonce pas deux fois la même entreprise (mémoire de l'appareil)", async () => {
    const { load, memory } = world("created");
    memory.markAnnounced("company-1");
    const result = await load.execute();
    expect(result.ok && result.value.welcome).toBeNull();
  });

  it("l'annonce faite est mémorisée par entreprise, sans toucher aux autres", () => {
    const { load, memory } = world("created");
    load.acknowledge("company-1");
    expect(memory.wasAnnounced("company-1")).toBe(true);
    expect(memory.wasAnnounced("company-2")).toBe(false);
  });

  it("session absente : l'échec `unauthenticated` est transmis et rien n'est mémorisé", async () => {
    const { load, api, memory } = world();
    api.access = err({ kind: "unauthenticated" });
    expect(await load.execute()).toEqual({ ok: false, error: { kind: "unauthenticated" } });
    expect(memory.announced.size).toBe(0);
  });

  it("API indisponible : l'échec est transmis", async () => {
    const { load, api } = world();
    api.access = err({ kind: "unavailable" });
    expect(await load.execute()).toEqual({ ok: false, error: { kind: "unavailable" } });
  });
});
