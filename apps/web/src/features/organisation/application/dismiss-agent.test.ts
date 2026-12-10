import { describe, expect, it } from "vitest";
import { recordLocks } from "../../../testing/lock-recorder";
import {
  agentFixture,
  officeFixture,
  routineFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { DismissAgent } from "./dismiss-agent";

describe("DismissAgent", () => {
  it("congédie l'agent, garde ses tâches terminées avec agentId null, journalise", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [
        taskFixture({ id: "t1", status: "review" }),
        taskFixture({ id: "t2", status: "done" }),
      ],
    });
    expect(await new DismissAgent(...world.deps).execute("agent-1")).toEqual({
      ok: true,
      value: { routinesDeleted: 0 },
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.agents).toEqual([]);
    expect(snapshot.tasks.map((t) => t.agentId)).toEqual([null, null]);
    expect(snapshot.activity).toMatchObject([
      { kind: "agent.dismissed", agentId: "agent-1", officeId: "office-1" },
    ]);
  });

  it("renvoie not_found pour un agent inconnu", async () => {
    const world = createOrganisationWorld();
    expect(await new DismissAgent(...world.deps).execute("absent")).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("refuse si l'agent a des tâches à faire ou en cours", async () => {
    for (const status of ["todo", "in_progress"] as const) {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        tasks: [taskFixture({ status })],
      });
      expect(await new DismissAgent(...world.deps).execute("agent-1")).toMatchObject({
        error: { code: "agent_has_open_tasks" },
      });
      expect(world.uow.snapshot().agents).toHaveLength(1);
    }
  });
});

describe("DismissAgent : CEO (#87)", () => {
  it("refuse de renvoyer le CEO", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", seats: 6 })],
      agents: [
        agentFixture({ id: "agent-ceo", kind: "ceo", officeId: "office-ceo", allowedTools: [] }),
      ],
    });
    expect(await new DismissAgent(...world.deps).execute("agent-ceo")).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
    expect(world.uow.snapshot().agents).toHaveLength(1);
    expect(world.uow.snapshot().activity).toEqual([]);
  });
});

describe("DismissAgent : routines (#122)", () => {
  const link = { routineId: "routine-1", dueAt: 100, manual: false };

  it("supprime les routines de l'agent, détache leurs tâches et compte les routines supprimées", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      routines: [
        routineFixture(),
        routineFixture({ id: "routine-wf", assignee: { kind: "workflow", workflowId: "wf" } }),
      ],
      tasks: [taskFixture({ id: "t1", status: "done", routine: link })],
    });
    const result = await new DismissAgent(...world.deps).execute("agent-1");
    expect(result).toEqual({ ok: true, value: { routinesDeleted: 1 } });
    const snapshot = world.uow.snapshot();
    expect(snapshot.routines.map((routine) => routine.id)).toEqual(["routine-wf"]);
    expect(snapshot.tasks).toMatchObject([{ id: "t1", agentId: null, routine: null }]);
  });

  it("annonce zéro routine quand l'agent n'en avait pas", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
    expect(await new DismissAgent(...world.deps).execute("agent-1")).toEqual({
      ok: true,
      value: { routinesDeleted: 0 },
    });
  });

  it("verrouille dans l'ordre de la répartition : répartition, agent, routine", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      routines: [routineFixture()],
    });
    const locks: string[] = [];
    await new DismissAgent(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "agent-1",
    );
    expect(locks).toEqual(["dispatch", "agent:agent-1", "routine:routine-1"]);
  });

  it("ne supprime rien quand le congé est refusé (tâche en cours)", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      routines: [routineFixture()],
      tasks: [taskFixture({ status: "in_progress" })],
    });
    expect(await new DismissAgent(...world.deps).execute("agent-1")).toMatchObject({
      error: { code: "agent_has_open_tasks" },
    });
    expect(world.uow.snapshot().routines).toHaveLength(1);
  });
});
