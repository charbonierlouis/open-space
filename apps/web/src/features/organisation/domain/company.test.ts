import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMPANY_NAME,
  canAccess,
  claimLegacyCompany,
  createCompany,
  createLegacyCompany,
  renameCompany,
  type Company,
} from "./company";
import { MAX_NAME_LENGTH } from "./entity";

const creation = { id: "company-1", now: 1000 };

const owned = (): Company => {
  const result = createCompany(creation, { ownerUserId: "user-a" });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("createCompany", () => {
  it("crée une entreprise vide appartenant à son propriétaire, avec le nom par défaut", () => {
    expect(owned()).toEqual({
      id: "company-1",
      name: DEFAULT_COMPANY_NAME,
      ownerUserId: "user-a",
      claimedLegacy: false,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it("normalise le nom demandé (espaces retirés)", () => {
    const result = createCompany(creation, { ownerUserId: "user-a", name: "  Acme  " });
    expect(result).toMatchObject({ ok: true, value: { name: "Acme" } });
  });

  it("refuse un nom vide ou trop long", () => {
    for (const name of ["   ", "x".repeat(MAX_NAME_LENGTH + 1)]) {
      expect(createCompany(creation, { ownerUserId: "user-a", name })).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "name" },
      });
    }
  });

  it("refuse un propriétaire sans identifiant", () => {
    expect(createCompany(creation, { ownerUserId: "  " })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "ownerUserId" },
    });
  });
});

describe("createLegacyCompany", () => {
  it("crée l'entreprise héritée : sans propriétaire, en attente d'un premier compte", () => {
    expect(createLegacyCompany(creation)).toEqual({
      id: "company-1",
      name: DEFAULT_COMPANY_NAME,
      ownerUserId: null,
      claimedLegacy: false,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });
});

describe("claimLegacyCompany", () => {
  it("rattache l'entreprise héritée au compte et garde la trace de l'héritage", () => {
    const claimed = claimLegacyCompany(createLegacyCompany(creation), "user-a", 2000);
    expect(claimed).toMatchObject({
      ok: true,
      value: { ownerUserId: "user-a", claimedLegacy: true, updatedAt: 2000, createdAt: 1000 },
    });
  });

  it("refuse une entreprise qui a déjà un propriétaire (jamais rattachée deux fois)", () => {
    expect(claimLegacyCompany(owned(), "user-b", 2000)).toMatchObject({
      ok: false,
      error: { code: "company_already_owned" },
    });
  });

  it("refuse un compte sans identifiant", () => {
    expect(claimLegacyCompany(createLegacyCompany(creation), "", 2000)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "ownerUserId" },
    });
  });
});

describe("renameCompany", () => {
  it("renomme et met à jour l'horodatage", () => {
    expect(renameCompany(owned(), "  Acme ", 3000)).toMatchObject({
      ok: true,
      value: { name: "Acme", updatedAt: 3000, createdAt: 1000, ownerUserId: "user-a" },
    });
  });

  it("refuse un nom vide ou trop long", () => {
    expect(renameCompany(owned(), " ", 3000)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "name" },
    });
    expect(renameCompany(owned(), "x".repeat(MAX_NAME_LENGTH + 1), 3000)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "name" },
    });
  });
});

describe("canAccess (cloisonnement)", () => {
  it("autorise le propriétaire, refuse tout autre compte", () => {
    expect(canAccess(owned(), "user-a")).toBe(true);
    expect(canAccess(owned(), "user-b")).toBe(false);
  });

  it("refuse tout le monde tant que l'entreprise héritée n'est pas rattachée", () => {
    expect(canAccess(createLegacyCompany(creation), "user-a")).toBe(false);
  });
});
