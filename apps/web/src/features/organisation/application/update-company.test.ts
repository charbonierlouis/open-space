import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { InMemoryCompanyUnitOfWork } from "../../../testing/in-memory-companies";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import { createLegacyCompany } from "../domain/company";
import { UpdateCompany } from "./update-company";
import { ResolveCompany } from "./resolve-company";

async function setup() {
  const companies = new InMemoryCompanyUnitOfWork();
  const clock = new FakeClock(1_000);
  const resolve = new ResolveCompany(companies, new SequentialIdGenerator("company"), clock, {
    mayClaimLegacy: true,
  });
  const first = await resolve.execute({ userId: "user-a" });
  if (!first.ok) throw new Error("résolution refusée");
  clock.advance(500);
  return {
    companies,
    companyId: first.value.company.id,
    rename: new UpdateCompany(companies, clock),
  };
}

describe("UpdateCompany : renommer", () => {
  it("renomme l'entreprise de l'utilisateur (utilisable dès la première connexion)", async () => {
    const { companies, companyId, rename } = await setup();
    const result = await rename.execute({ userId: "user-a" }, companyId, { name: "  Acme " });
    expect(result).toMatchObject({
      ok: true,
      value: { id: companyId, name: "Acme", updatedAt: 1_500 },
    });
    expect(companies.snapshot()[0]).toMatchObject({ name: "Acme", ownerUserId: "user-a" });
  });

  it("refuse un nom invalide sans rien écrire", async () => {
    const { companies, companyId, rename } = await setup();
    const before = companies.snapshot();
    expect(await rename.execute({ userId: "user-a" }, companyId, { name: " " })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "name" },
    });
    expect(companies.snapshot()).toEqual(before);
  });

  it("répond not_found (jamais un refus) pour l'entreprise d'un autre utilisateur", async () => {
    const { companies, companyId, rename } = await setup();
    const before = companies.snapshot();
    expect(await rename.execute({ userId: "user-b" }, companyId, { name: "Pirate" })).toMatchObject(
      {
        ok: false,
        error: { code: "not_found" },
      },
    );
    expect(companies.snapshot()).toEqual(before);
  });

  it("répond not_found pour une entreprise inconnue ou héritée non rattachée", async () => {
    const { companies, rename } = await setup();
    companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    for (const id of ["inconnue", "legacy"]) {
      expect(await rename.execute({ userId: "user-a" }, id, { name: "X" })).toMatchObject({
        ok: false,
        error: { code: "not_found" },
      });
    }
  });

  it("refuse une requête sans utilisateur", async () => {
    const { companyId, rename } = await setup();
    expect(await rename.execute(null, companyId, { name: "X" })).toMatchObject({
      ok: false,
      error: { code: "unauthenticated" },
    });
  });
});

describe("UpdateCompany : « Laisser le CEO confier directement » (#88)", () => {
  it("est désactivé par défaut, s'active et se désactive", async () => {
    const { companies, companyId, rename: update } = await setup();
    expect(companies.snapshot()[0]).toMatchObject({ ceoAutoAssign: false });
    expect(
      await update.execute({ userId: "user-a" }, companyId, { ceoAutoAssign: true }),
    ).toMatchObject({
      ok: true,
      value: { ceoAutoAssign: true, name: "Mon entreprise", updatedAt: 1_500 },
    });
    expect(companies.snapshot()[0]).toMatchObject({ ceoAutoAssign: true });
    await update.execute({ userId: "user-a" }, companyId, { ceoAutoAssign: false });
    expect(companies.snapshot()[0]).toMatchObject({ ceoAutoAssign: false });
  });

  it("un autre utilisateur ne peut pas le modifier (not_found)", async () => {
    const { companies, companyId, rename: update } = await setup();
    const before = companies.snapshot();
    expect(
      await update.execute({ userId: "user-b" }, companyId, { ceoAutoAssign: true }),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(companies.snapshot()).toEqual(before);
  });

  it("nom invalide + réglage : rien n'est écrit (tout ou rien)", async () => {
    const { companies, companyId, rename: update } = await setup();
    const before = companies.snapshot();
    expect(
      await update.execute({ userId: "user-a" }, companyId, { name: " ", ceoAutoAssign: true }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "name" } });
    expect(companies.snapshot()).toEqual(before);
  });
});

describe("UpdateCompany : nombre maximal d'agents (#409)", () => {
  it("vaut 3 par défaut, s'enregistre et survit aux autres réglages", async () => {
    const { companies, companyId, rename: update } = await setup();
    expect(companies.snapshot()[0]).toMatchObject({ maxConcurrentAgents: 3 });
    await update.execute({ userId: "user-a" }, companyId, { maxConcurrentAgents: 7 });
    await update.execute({ userId: "user-a" }, companyId, { name: "Acme" });
    expect(companies.snapshot()[0]).toMatchObject({ maxConcurrentAgents: 7, name: "Acme" });
  });

  it.each([0, 11, 2.5])("refuse %d et conserve l'ancienne valeur", async (value) => {
    const { companies, companyId, rename: update } = await setup();
    await update.execute({ userId: "user-a" }, companyId, { maxConcurrentAgents: 7 });
    expect(
      await update.execute({ userId: "user-a" }, companyId, { maxConcurrentAgents: value }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "maxConcurrentAgents" } });
    expect(companies.snapshot()[0]).toMatchObject({ maxConcurrentAgents: 7 });
  });
});

describe("UpdateCompany : modifications simultanées (#409)", () => {
  it("un renommage concurrent n'annule jamais une baisse de la limite", async () => {
    const { companies, companyId, rename: update } = await setup();
    const user = { userId: "user-a" };
    await Promise.all([
      update.execute(user, companyId, { maxConcurrentAgents: 1 }),
      update.execute(user, companyId, { name: "Acme" }),
    ]);
    expect(companies.snapshot()[0]).toMatchObject({ maxConcurrentAgents: 1, name: "Acme" });
  });
});
