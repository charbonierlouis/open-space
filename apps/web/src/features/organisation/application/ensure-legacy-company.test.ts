import { describe, expect, it } from "vitest";
import { createLegacyCompany } from "../domain/company";
import { FakeClock } from "../../../testing/fake-clock";
import { InMemoryCompanyUnitOfWork } from "../../../testing/in-memory-companies";
import { InMemoryOrganisationStore } from "../../../testing/in-memory-organisation";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import { EnsureLegacyCompany } from "./ensure-legacy-company";
import { ResolveCompany } from "./resolve-company";

function setup() {
  const store = new InMemoryOrganisationStore();
  const companies = new InMemoryCompanyUnitOfWork(store);
  const ids = new SequentialIdGenerator("company");
  const clock = new FakeClock(1_000);
  return {
    companies,
    store,
    ensure: new EnsureLegacyCompany(companies, ids, clock),
    resolve: new ResolveCompany(companies, ids, clock, { mayClaimLegacy: true }),
  };
}

describe("EnsureLegacyCompany", () => {
  it("crée l'entreprise héritée (sans propriétaire) quand aucune n'existe, rejouable", async () => {
    const { companies, ensure } = setup();
    expect(await ensure.execute()).toMatchObject({
      ok: true,
      value: { outcome: "created", company: { ownerUserId: null } },
    });
    expect(await ensure.execute()).toMatchObject({ ok: true, value: { outcome: "reused" } });
    expect(companies.snapshot()).toHaveLength(1);
  });

  it("l'entreprise héritée créée est rattachée au premier compte qui se connecte", async () => {
    const { ensure, resolve } = setup();
    await ensure.execute();
    expect(await resolve.execute({ userId: "user-a" })).toMatchObject({
      ok: true,
      value: { outcome: "claimed_legacy" },
    });
  });

  it("ne crée rien quand toutes les entreprises ont un propriétaire, et le dit (outcome none)", async () => {
    const { companies, ensure, resolve } = setup();
    await ensure.execute();
    await resolve.execute({ userId: "user-a" });
    expect(await ensure.execute()).toMatchObject({
      ok: true,
      value: { outcome: "none", company: null },
    });
    expect(companies.snapshot()).toHaveLength(1);
  });

  it("rejoué après un `db:seed` et un compte : n'ajoute jamais une seconde entreprise héritée", async () => {
    const { companies, ensure, resolve } = setup();
    await ensure.execute();
    await resolve.execute({ userId: "user-a" });
    await resolve.execute({ userId: "user-b" });
    await ensure.execute();
    await ensure.execute();
    expect(companies.snapshot()).toHaveLength(2);
    expect(companies.snapshot().every((c) => c.ownerUserId !== null)).toBe(true);
  });

  it("ne crée rien sur une base qui a déjà des entreprises toutes possédées (sans héritage)", async () => {
    const { companies, ensure, resolve } = setup();
    await resolve.execute({ userId: "user-a" });
    expect(await ensure.execute()).toMatchObject({ ok: true, value: { outcome: "none" } });
    expect(companies.snapshot()).toHaveLength(1);
  });

  it("réutilise l'entreprise héritée sans propriétaire même si d'autres entreprises existent", async () => {
    const { companies, ensure, resolve } = setup();
    companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    await resolve.execute({ userId: "user-a" }); // rattache l'héritage
    companies.put(createLegacyCompany({ id: "legacy-2", now: 2 }));
    expect(await ensure.execute()).toMatchObject({
      ok: true,
      value: { outcome: "reused", company: { id: "legacy-2" } },
    });
    expect(companies.snapshot()).toHaveLength(2);
  });
});

describe("EnsureLegacyCompany : bureau du CEO (#87)", () => {
  it("l'entreprise héritée créée a son bureau du CEO et son agent CEO", async () => {
    const { store, ensure } = setup();
    const result = await ensure.execute();
    expect(result).toMatchObject({ ok: true, value: { outcome: "created" } });
    const snapshot = store.forCompany("company-1").snapshot();
    expect(snapshot.offices).toMatchObject([{ kind: "ceo" }]);
    expect(snapshot.agents).toMatchObject([{ kind: "ceo" }]);
  });

  it("rejoué, ne crée pas un second bureau du CEO", async () => {
    const { store, ensure } = setup();
    await ensure.execute();
    await ensure.execute();
    expect(store.forCompany("company-1").snapshot().offices).toHaveLength(1);
  });
});
