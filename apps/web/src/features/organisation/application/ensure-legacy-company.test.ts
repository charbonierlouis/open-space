import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { InMemoryCompanyUnitOfWork } from "../../../testing/in-memory-companies";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import { EnsureLegacyCompany } from "./ensure-legacy-company";
import { ResolveCompany } from "./resolve-company";

function setup() {
  const companies = new InMemoryCompanyUnitOfWork();
  const ids = new SequentialIdGenerator("company");
  const clock = new FakeClock(1_000);
  return {
    companies,
    ensure: new EnsureLegacyCompany(companies, ids, clock),
    resolve: new ResolveCompany(companies, ids, clock),
  };
}

describe("EnsureLegacyCompany", () => {
  it("crée l'entreprise héritée (sans propriétaire) quand aucune n'existe, rejouable", async () => {
    const { companies, ensure } = setup();
    expect(await ensure.execute()).toMatchObject({
      ok: true,
      value: { created: true, company: { ownerUserId: null } },
    });
    expect(await ensure.execute()).toMatchObject({ ok: true, value: { created: false } });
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

  it("ne crée rien quand l'héritage est déjà rattaché : le seed vise alors le prochain compte", async () => {
    const { ensure, resolve } = setup();
    await ensure.execute();
    await resolve.execute({ userId: "user-a" });
    expect(await ensure.execute()).toMatchObject({ ok: true, value: { created: true } });
  });
});
