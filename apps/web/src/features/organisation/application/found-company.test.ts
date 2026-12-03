import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { InMemoryCompanyUnitOfWork } from "../../../testing/in-memory-companies";
import { InMemoryOrganisationStore } from "../../../testing/in-memory-organisation";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import { createCompany } from "../domain/company";
import { FoundCompany } from "./found-company";

function setup() {
  const store = new InMemoryOrganisationStore();
  const companies = new InMemoryCompanyUnitOfWork(store);
  const found = new FoundCompany(new SequentialIdGenerator("ceo"), new FakeClock(2_000));
  const company = createCompany({ id: "company-1", now: 1_000 }, { ownerUserId: "user-a" });
  if (!company.ok) throw new Error(company.error.message);
  return { store, companies, found, company: company.value };
}

describe("FoundCompany", () => {
  it("enregistre l'entreprise avec son bureau du CEO et son agent CEO, dans la même transaction", async () => {
    const { store, companies, found, company } = setup();
    const result = await companies.run((tx) => found.executeIn(tx, company));
    expect(result).toEqual({ ok: true, value: undefined });
    expect(companies.snapshot()).toEqual([company]);
    const { offices, agents } = store.forCompany("company-1").snapshot();
    expect(offices).toMatchObject([
      { id: "ceo-1", kind: "ceo", slot: { x: 0, y: 0 }, createdAt: 2_000 },
    ]);
    expect(agents).toMatchObject([{ id: "ceo-2", kind: "ceo", officeId: "ceo-1" }]);
  });

  it("n'écrit rien si la transaction échoue après la fondation (tout ou rien)", async () => {
    const { store, companies, found, company } = setup();
    await expect(
      companies.run(async (tx) => {
        await found.executeIn(tx, company);
        throw new Error("panne");
      }),
    ).rejects.toThrow("panne");
    expect(companies.snapshot()).toEqual([]);
    expect(store.forCompany("company-1").snapshot()).toMatchObject({ offices: [], agents: [] });
  });

  it("refuse de fonder deux fois la même entreprise (un seul bureau du CEO)", async () => {
    const { store, companies, found, company } = setup();
    await companies.run((tx) => found.executeIn(tx, company));
    const again = await companies.run((tx) => found.executeIn(tx, company));
    expect(again).toMatchObject({ ok: false, error: { code: "ceo_office_exists" } });
    expect(store.forCompany("company-1").snapshot().offices).toHaveLength(1);
  });
});
