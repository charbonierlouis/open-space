import { describe, expect, it } from "vitest";
import {
  describeAgentConversationIsolationContract,
  describeAgentConversationRepositoryContract,
} from "./agent-conversation-repository-contract";
import {
  describeAgentLimitContract,
  describeCompanyRepositoryContract,
} from "./company-repository-contract";
import {
  describeConversationIsolationContract,
  describeConversationRepositoryContract,
} from "./conversation-repository-contract";
import { InMemoryCompanyUnitOfWork } from "./in-memory-companies";
import {
  InMemoryOrganisationStore,
  InMemoryOrganisationUnitOfWork,
} from "./in-memory-organisation";
import {
  describeRoutineIsolationContract,
  describeRoutineRepositoryContract,
} from "./routine-repository-contract";
import {
  describeCompanyIsolationContract,
  describeOrganisationRepositoryContract,
  uid,
} from "./organisation-repository-contract";

describeOrganisationRepositoryContract(
  "InMemoryOrganisationUnitOfWork",
  () => new InMemoryOrganisationUnitOfWork(),
);

describeAgentConversationRepositoryContract(
  "InMemoryOrganisationUnitOfWork",
  () => new InMemoryOrganisationUnitOfWork(),
);

describeAgentConversationIsolationContract("InMemoryOrganisationStore", () => ({
  store: new InMemoryOrganisationStore(),
  companyA: uid("company-a"),
  companyB: uid("company-b"),
}));

describeCompanyIsolationContract("InMemoryOrganisationStore", () => ({
  store: new InMemoryOrganisationStore(),
  companyA: uid("company-a"),
  companyB: uid("company-b"),
}));

describeRoutineRepositoryContract(
  "InMemoryOrganisationUnitOfWork",
  () => new InMemoryOrganisationUnitOfWork(),
);

describeRoutineIsolationContract("InMemoryOrganisationStore", () => ({
  store: new InMemoryOrganisationStore(),
  companyA: uid("company-a"),
  companyB: uid("company-b"),
}));

describeConversationRepositoryContract(
  "InMemoryOrganisationUnitOfWork",
  () => new InMemoryOrganisationUnitOfWork(),
);

describeConversationIsolationContract("InMemoryOrganisationStore", () => ({
  store: new InMemoryOrganisationStore(),
  companyA: uid("company-a"),
  companyB: uid("company-b"),
}));

describeCompanyRepositoryContract(
  "InMemoryCompanyUnitOfWork",
  () => new InMemoryCompanyUnitOfWork(),
);

describeAgentLimitContract("InMemoryCompanyUnitOfWork", async () => {
  const store = new InMemoryOrganisationStore();
  return { companies: new InMemoryCompanyUnitOfWork(store), store };
});

describe("verrous par entreprise (faux en mémoire)", () => {
  it("la création de bureau et la répartition d'une entreprise ne bloquent pas une autre entreprise", async () => {
    const store = new InMemoryOrganisationStore();
    const a = store.forCompany("company-a");
    const b = store.forCompany("company-b");
    let releaseA!: () => void;
    const holdA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const aHolding = a.run(async (tx) => {
      await tx.offices.lockCreation();
      await tx.tasks.lockDispatch();
      await holdA;
    });
    // B passe alors que A tient ses verrous (sinon ce test ne se terminerait pas).
    const bDone: string[] = [];
    await b.run(async (tx) => {
      await tx.offices.lockCreation();
      await tx.tasks.lockDispatch();
      bDone.push("b");
    });
    expect(bDone).toEqual(["b"]);
    releaseA();
    await aHolding;
  });

  it("au sein d'une même entreprise, les verrous se sérialisent", async () => {
    const store = new InMemoryOrganisationStore();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const hold = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const first = store.forCompany("company-a").run(async (tx) => {
      await tx.offices.lockCreation();
      order.push("first-locked");
      await hold;
      order.push("first-done");
    });
    await Promise.resolve();
    const second = store.forCompany("company-a").run(async (tx) => {
      await tx.offices.lockCreation();
      order.push("second-locked");
    });
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    expect(order).toEqual(["first-locked"]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["first-locked", "first-done", "second-locked"]);
  });
});
