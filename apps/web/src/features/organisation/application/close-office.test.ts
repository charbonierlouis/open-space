import { describe, expect, it } from "vitest";
import {
  agentFixture,
  agentGroupFixture,
  deliverableFixture,
  officeFixture,
  routineFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { archiveCutoff } from "../domain/task";
import { CloseOffice } from "./close-office";

describe("CloseOffice", () => {
  it("ferme un bureau vide et journalise office.closed", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toEqual({
      ok: true,
      value: { routinesDeleted: 0 },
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
    expect(locks).toEqual(["dispatch", "creation", "office:office-1"]);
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

describe("CloseOffice : routines (#122)", () => {
  it("supprime les routines du bureau (workflow) et les compte", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      routines: [routineFixture({ assignee: { kind: "workflow", workflowId: "wf" } })],
    });
    const result = await new CloseOffice(...world.deps).execute("office-1");
    expect(result).toEqual({ ok: true, value: { routinesDeleted: 1 } });
    expect(world.uow.snapshot().routines).toEqual([]);
  });

  it("suit le bureau actuel de l'agent : sa routine survit à la fermeture de l'ancien bureau", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
      agents: [agentFixture({ officeId: "office-2" })],
      // Créée quand l'agent était dans « office-1 » (bureau figé de la routine).
      routines: [routineFixture({ officeId: "office-1" })],
    });
    const result = await new CloseOffice(...world.deps).execute("office-1");
    expect(result).toEqual({ ok: true, value: { routinesDeleted: 0 } });
    expect(world.uow.snapshot().routines).toMatchObject([
      { id: "routine-1", officeId: "office-2" },
    ]);
  });

  it("verrouille dans l'ordre de la répartition : répartition, création, bureau, routine", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      routines: [routineFixture({ assignee: { kind: "workflow", workflowId: "wf" } })],
    });
    const locks: string[] = [];
    await new CloseOffice(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "office-1",
    );
    expect(locks).toEqual(["dispatch", "creation", "office:office-1", "routine:routine-1"]);
  });

  it("ne supprime rien quand la fermeture est refusée", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      routines: [routineFixture()],
    });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({
      error: { code: "office_not_empty" },
    });
    expect(world.uow.snapshot().routines).toHaveLength(1);
  });
});

describe("CloseOffice : tâches archivées (#449)", () => {
  const ceoOffice = officeFixture({
    id: "office-ceo",
    kind: "ceo",
    workingDirectory: "",
    slot: { x: 1, y: 0 },
  });
  // Terminée il y a un peu plus de 24 h à l'heure du monde de test (1 000).
  const archived = taskFixture({
    agentId: null,
    status: "done",
    completedAt: archiveCutoff(1_000) - 1,
  });
  const deliverable = deliverableFixture({ agentId: null });

  it("ferme un bureau qui n'a que des tâches archivées, rattachées au bureau du CEO", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), ceoOffice],
      groups: [agentGroupFixture({ memberIds: [] })],
      tasks: [{ ...archived, groupId: agentGroupFixture().id }],
    });
    await world.uow.run((tx) => tx.deliverables.saveAll([deliverable]));
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({ ok: true });
    const snapshot = world.uow.snapshot();
    expect(snapshot.offices.map((o) => o.id)).toEqual(["office-ceo"]);
    expect(snapshot.tasks).toEqual([{ ...archived, officeId: "office-ceo", groupId: null }]);
    expect(snapshot.deliverables).toEqual([{ ...deliverable, officeId: "office-ceo" }]);
  });

  it("refuse sans rien déplacer s'il reste aussi une tâche de la vue courante", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), ceoOffice],
      tasks: [archived, { ...archived, id: "task-2", completedAt: archiveCutoff(1_000) }],
    });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({
      error: { code: "office_not_empty" },
    });
    expect(world.uow.snapshot().tasks.map((t) => t.officeId)).toEqual(["office-1", "office-1"]);
  });

  it("refuse s'il n'y a pas de bureau du CEO pour les accueillir", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], tasks: [archived] });
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({
      error: { code: "office_not_empty" },
    });
  });
});
