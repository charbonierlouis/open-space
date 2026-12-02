import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { CloseOffice } from "./close-office";

describe("CloseOffice", () => {
  it("ferme un bureau vide et journalise office.closed", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toEqual({
      ok: true,
      value: undefined,
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.offices).toEqual([]);
    expect(snapshot.activity).toMatchObject([{ kind: "office.closed", officeId: "office-1" }]);
  });

  it("renvoie not_found pour un bureau inconnu", async () => {
    const world = createOrganisationWorld();
    expect(await new CloseOffice(...world.deps).execute("absent")).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("refuse si le bureau a encore un agent", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({
      error: { code: "office_not_empty" },
    });
    expect(world.uow.snapshot().offices).toHaveLength(1);
  });

  it("refuse si le bureau a encore une tâche", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], tasks: [taskFixture({ agentId: null })] });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({
      error: { code: "office_not_empty" },
    });
  });

  it("prend le verrou de création avant la ligne du bureau (même ordre que l'ouverture)", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const locks: string[] = [];
    await new CloseOffice(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "office-1",
    );
    expect(locks).toEqual(["creation", "office:office-1"]);
  });
});

describe("CloseOffice : bureau du CEO (#87)", () => {
  it("refuse de fermer le bureau du CEO (même vide de tâches), sans rien écrire", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", seats: 6 })],
      agents: [
        agentFixture({ id: "agent-ceo", kind: "ceo", officeId: "office-ceo", allowedTools: [] }),
      ],
    });
    expect(await new CloseOffice(...world.deps).execute("office-ceo")).toMatchObject({
      ok: false,
      error: { code: "ceo_office_locked" },
    });
    expect(world.uow.snapshot().offices).toHaveLength(1);
    expect(world.uow.snapshot().activity).toEqual([]);
  });
});
