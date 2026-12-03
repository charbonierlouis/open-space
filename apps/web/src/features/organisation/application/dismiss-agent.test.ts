import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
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
      value: undefined,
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
