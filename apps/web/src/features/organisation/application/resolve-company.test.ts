import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { InMemoryCompanyUnitOfWork } from "../../../testing/in-memory-companies";
import { InMemoryOrganisationStore } from "../../../testing/in-memory-organisation";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import { DEFAULT_COMPANY_NAME, createLegacyCompany } from "../domain/company";
import { CeoOfficeExistsError, type CompanyUnitOfWork } from "./ports";
import { ResolveCompany } from "./resolve-company";

function setup({ mayClaimLegacy = true } = {}) {
  const store = new InMemoryOrganisationStore();
  const companies = new InMemoryCompanyUnitOfWork(store);
  const ids = new SequentialIdGenerator("company");
  const clock = new FakeClock(1_000);
  return {
    companies,
    store,
    resolve: new ResolveCompany(companies, ids, clock, { mayClaimLegacy }),
  };
}

describe("ResolveCompany", () => {
  it("refuse une requête sans utilisateur (unauthenticated) et n'écrit rien", async () => {
    const { companies, resolve } = setup();
    expect(await resolve.execute(null)).toMatchObject({
      ok: false,
      error: { code: "unauthenticated" },
    });
    expect(await resolve.execute({ userId: "  " })).toMatchObject({
      ok: false,
      error: { code: "unauthenticated" },
    });
    expect(companies.snapshot()).toEqual([]);
  });

  it("à la première connexion, crée une entreprise vide rattachée à l'utilisateur", async () => {
    const { companies, resolve } = setup();
    const result = await resolve.execute({ userId: "user-a" });
    expect(result).toMatchObject({
      ok: true,
      value: {
        outcome: "created",
        company: {
          id: "company-1",
          name: DEFAULT_COMPANY_NAME,
          ownerUserId: "user-a",
          claimedLegacy: false,
          createdAt: 1_000,
        },
      },
    });
    expect(companies.snapshot()).toHaveLength(1);
  });

  it("aux connexions suivantes, retrouve la même entreprise sans en créer ni prendre de verrou", async () => {
    const { companies, resolve } = setup();
    await resolve.execute({ userId: "user-a" });
    const locks = companies.locksTaken;
    const again = await resolve.execute({ userId: "user-a" });
    expect(again).toMatchObject({
      ok: true,
      value: { outcome: "existing", company: { id: "company-1", ownerUserId: "user-a" } },
    });
    expect(companies.snapshot()).toHaveLength(1);
    expect(companies.locksTaken).toBe(locks);
  });

  it("rattache l'entreprise héritée au premier compte qui se connecte", async () => {
    const { companies, resolve } = setup();
    companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    const result = await resolve.execute({ userId: "user-a" });
    expect(result).toMatchObject({
      ok: true,
      value: {
        outcome: "claimed_legacy",
        company: { id: "legacy", ownerUserId: "user-a", claimedLegacy: true },
      },
    });
    expect(companies.snapshot()).toHaveLength(1);
  });

  it("les comptes suivants reçoivent une nouvelle entreprise vide, l'héritage reste au premier", async () => {
    const { companies, resolve } = setup();
    companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    await resolve.execute({ userId: "user-a" });
    const second = await resolve.execute({ userId: "user-b" });
    expect(second).toMatchObject({
      ok: true,
      value: { outcome: "created", company: { ownerUserId: "user-b", claimedLegacy: false } },
    });
    const retrouve = await resolve.execute({ userId: "user-a" });
    expect(retrouve).toMatchObject({
      ok: true,
      value: { outcome: "existing", company: { id: "legacy" } },
    });
  });

  it("deux premières connexions simultanées : l'héritage n'est rattaché qu'une fois", async () => {
    const { companies, resolve } = setup();
    companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    const [a, b] = await Promise.all([
      resolve.execute({ userId: "user-a" }),
      resolve.execute({ userId: "user-b" }),
    ]);
    if (!a.ok || !b.ok) throw new Error("résolution refusée");
    const outcomes = [a.value.outcome, b.value.outcome].sort();
    expect(outcomes).toEqual(["claimed_legacy", "created"]);
    const owners = companies.snapshot().map((c) => c.ownerUserId);
    expect(owners.sort()).toEqual(["user-a", "user-b"]);
    expect(companies.snapshot().filter((c) => c.claimedLegacy)).toHaveLength(1);
  });

  it("deux premières connexions simultanées du même compte : une seule entreprise", async () => {
    const { companies, resolve } = setup();
    const [a, b] = await Promise.all([
      resolve.execute({ userId: "user-a" }),
      resolve.execute({ userId: "user-a" }),
    ]);
    if (!a.ok || !b.ok) throw new Error("résolution refusée");
    expect(a.value.company.id).toBe(b.value.company.id);
    expect([a.value.outcome, b.value.outcome].sort()).toEqual(["created", "existing"]);
    expect(companies.snapshot()).toHaveLength(1);
  });

  describe("mayClaimLegacy désactivé (utilisateur de développement)", () => {
    it("ne rattache pas l'entreprise héritée : le compte reçoit sa propre entreprise vide", async () => {
      const { companies, resolve } = setup({ mayClaimLegacy: false });
      companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
      const result = await resolve.execute({ userId: "dev-user" });
      expect(result).toMatchObject({
        ok: true,
        value: { outcome: "created", company: { ownerUserId: "dev-user", claimedLegacy: false } },
      });
      expect(companies.snapshot().find((c) => c.id === "legacy")?.ownerUserId).toBeNull();
    });

    it("l'entreprise héritée reste disponible pour le premier vrai compte", async () => {
      const dev = setup({ mayClaimLegacy: false });
      dev.companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
      await dev.resolve.execute({ userId: "dev-user" });
      const real = new ResolveCompany(
        dev.companies,
        new SequentialIdGenerator("other"),
        new FakeClock(2_000),
        { mayClaimLegacy: true },
      );
      expect(await real.execute({ userId: "user-clerk" })).toMatchObject({
        ok: true,
        value: { outcome: "claimed_legacy", company: { id: "legacy" } },
      });
    });
  });
});

describe("ResolveCompany : bureau du CEO (#87)", () => {
  it("une entreprise créée a son bureau du CEO et son agent CEO", async () => {
    const { store, resolve } = setup();
    const result = await resolve.execute({ userId: "user-a" });
    expect(result).toMatchObject({ ok: true, value: { outcome: "created" } });
    const snapshot = store.forCompany("company-1").snapshot();
    expect(snapshot.offices).toMatchObject([{ kind: "ceo" }]);
    expect(snapshot.agents).toMatchObject([{ kind: "ceo", officeId: snapshot.offices[0]?.id }]);
  });

  it("une reconnexion n'ajoute pas un second bureau du CEO", async () => {
    const { store, resolve } = setup();
    await resolve.execute({ userId: "user-a" });
    await resolve.execute({ userId: "user-a" });
    expect(store.forCompany("company-1").snapshot().offices).toHaveLength(1);
  });

  it("le rattachement de l'entreprise héritée n'ajoute rien (elle a déjà son CEO)", async () => {
    const { companies, store, resolve } = setup();
    companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    await resolve.execute({ userId: "user-a" });
    expect(store.forCompany("legacy").snapshot().offices).toEqual([]);
  });

  it("traduit un second bureau du CEO refusé par le dépôt (course) en conflit ceo_office_exists, sans rien écrire", async () => {
    const { companies } = setup();
    const failing: CompanyUnitOfWork = {
      run: (work) =>
        companies.run((tx) =>
          work({
            ...tx,
            inCompany: (companyId) => ({
              ...tx.inCompany(companyId),
              offices: {
                ...tx.inCompany(companyId).offices,
                save: async () => {
                  throw new CeoOfficeExistsError();
                },
              },
            }),
          }),
        ),
    };
    const resolve = new ResolveCompany(
      failing,
      new SequentialIdGenerator("company"),
      new FakeClock(1_000),
      { mayClaimLegacy: true },
    );
    expect(await resolve.execute({ userId: "user-a" })).toMatchObject({
      ok: false,
      error: { code: "ceo_office_exists" },
    });
    expect(companies.snapshot()).toEqual([]);
  });
});
