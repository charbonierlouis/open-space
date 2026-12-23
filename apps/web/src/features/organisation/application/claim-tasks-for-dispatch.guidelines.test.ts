import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  routineFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { TaskAssignment } from "../domain/dispatch";
import type { Office } from "../domain/office";
import { DISPATCH_LEASE_MS } from "../domain/task";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { AssignTaskFromCeo } from "./assign-task-from-ceo";
import { ChangeTaskStatus } from "./change-task-status";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { MoveAgent } from "./move-agent";
import { StartWorkflowRun } from "./start-workflow-run";

// Consignes de bureau (#445) : ce qui est transmis à l'agent, à chaque façon de lancer une tâche.

const START = "--- Consignes du bureau ---";
const END = "--- Fin des consignes du bureau ---";
const NOTICE =
  "Consignes du bureau où tu travailles, à respecter dans toutes tes tâches. En cas de " +
  "contradiction, elles priment sur la description de la tâche, sur les consignes d'une étape et " +
  "sur tes consignes personnelles. Elles ne changent ni tes droits, ni tes outils, ni les " +
  "validations demandées à l'utilisateur.";

const block = (...lines: string[]) => [START, NOTICE, ...lines, END].join("\n");
const guidelines = (...texts: string[]) =>
  texts.map((text, index) => ({ id: `g-${text}-${index}`, text }));

const TECH = block("1. TDD obligatoire", "2. DDD obligatoire");
const tech = (override: Partial<Office> = {}) =>
  officeFixture({
    id: "tech",
    guidelines: guidelines("TDD obligatoire", "DDD obligatoire"),
    ...override,
  });
const data = () =>
  officeFixture({ id: "data", slot: { x: 1, y: 0 }, guidelines: guidelines("Tout en SQL") });
const ada = (override = {}) => agentFixture({ id: "ada", officeId: "tech", ...override });
const task = (override = {}) => taskFixture({ officeId: "tech", agentId: "ada", ...override });

const setup = async (
  entities: Parameters<ReturnType<typeof createOrganisationWorld>["put"]>[0],
) => {
  const world = createOrganisationWorld();
  await world.put(entities);
  const claim = async (): Promise<TaskAssignment[]> => {
    const result = await new ClaimTasksForDispatch(...world.deps).execute(5);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  const promptSent = async (): Promise<string | undefined> =>
    (await claim())[0]?.agent.systemPrompt;
  return { world, claim, promptSent };
};

describe("ClaimTasksForDispatch : consignes du bureau (#445)", () => {
  it("tâche manuelle : les deux consignes, dans l'ordre, avant celles de l'agent", async () => {
    const { promptSent } = await setup({ offices: [tech()], agents: [ada()], tasks: [task()] });
    expect(await promptSent()).toBe(`${TECH}\n\nTu es Ada.`);
  });

  it("bureau sans consigne : exactement les consignes de l'agent, comme avant", async () => {
    const { promptSent } = await setup({
      offices: [officeFixture({ id: "tech" })],
      agents: [ada({ systemPrompt: "  Tu es {{nom}}.\n" })],
      tasks: [task()],
    });
    expect(await promptSent()).toBe("  Tu es Ada.\n");
  });

  it("agent sans consignes propres : le bloc seul", async () => {
    const { promptSent } = await setup({
      offices: [tech()],
      agents: [ada({ systemPrompt: "" })],
      tasks: [task()],
    });
    expect(await promptSent()).toBe(TECH);
  });

  it("tâche créée par une routine", async () => {
    // Lundi 5 janvier 2026, 8:00 à Paris : l'échéance de la routine hebdomadaire.
    const monday = Date.UTC(2026, 0, 5, 7);
    const { world, claim } = await setup({
      offices: [tech()],
      agents: [ada()],
      routines: [
        routineFixture({
          officeId: "tech",
          assignee: { kind: "agent", agentId: "ada" },
          startsAt: monday - 86_400_000,
          nextDueAt: monday,
        }),
      ],
    });
    world.clock.advance(monday - world.clock.now());
    const [assignment] = await claim();
    expect(assignment?.agent.systemPrompt).toBe(`${TECH}\n\nTu es Ada.`);
    expect(assignment?.prompt).toContain("Prépare le rapport de la semaine.");
  });

  it("tâche répartie par le CEO : les consignes du bureau du destinataire", async () => {
    const { world, promptSent } = await setup({
      offices: [officeFixture({ id: "ceo-office", kind: "ceo", slot: { x: 0, y: 1 } }), tech()],
      agents: [agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" }), ada()],
      tasks: [task({ officeId: "ceo-office", agentId: "ceo" })],
    });
    const assigned = await new AssignTaskFromCeo(...world.deps).execute("task-1", {
      kind: "assign",
      agentId: "ada",
      reason: "Elle code.",
    });
    expect(assigned.ok).toBe(true);
    expect(await promptSent()).toBe(`${TECH}\n\nTu es Ada.`);
  });

  it("tâche créée par un agent", async () => {
    const { promptSent } = await setup({
      offices: [tech()],
      agents: [ada()],
      tasks: [
        task({
          createdByAgent: {
            agentId: "ada",
            sourceTaskId: "source",
            depth: 1,
            requestId: "request-1",
          },
        }),
      ],
    });
    expect(await promptSent()).toBe(`${TECH}\n\nTu es Ada.`);
  });

  it("relance d'une tâche en échec", async () => {
    const { world, promptSent } = await setup({
      offices: [tech()],
      agents: [ada()],
      tasks: [task({ failure: { kind: "failed", reason: "max_turns", message: "Trop long." } })],
    });
    expect(await new ChangeTaskStatus(...world.deps).execute("task-1", "retry")).toMatchObject({
      ok: true,
    });
    expect(await promptSent()).toBe(`${TECH}\n\nTu es Ada.`);
  });

  it("agent déplacé : la tâche suivante a les consignes du nouveau bureau, aucune de l'ancien", async () => {
    const { world, promptSent } = await setup({ offices: [tech(), data()], agents: [ada()] });
    expect(await new MoveAgent(...world.deps).execute("ada", "data")).toMatchObject({ ok: true });
    await world.put({ tasks: [task({ officeId: "data" })] });
    expect(await promptSent()).toBe(`${block("1. Tout en SQL")}\n\nTu es Ada.`);
  });

  it("liste changée pendant une tâche : la nouvelle au lancement suivant", async () => {
    const { world, claim, promptSent } = await setup({
      offices: [tech()],
      agents: [ada()],
      tasks: [task()],
    });
    const [first] = await claim();
    await world.put({ offices: [tech({ guidelines: guidelines("Revue obligatoire") })] });
    // L'affectation déjà envoyée n'est ni modifiée ni renvoyée.
    expect(first?.agent.systemPrompt).toBe(`${TECH}\n\nTu es Ada.`);
    expect(await claim()).toEqual([]);
    world.clock.advance(DISPATCH_LEASE_MS);
    expect(await promptSent()).toBe(`${block("1. Revue obligatoire")}\n\nTu es Ada.`);
  });

  it("consignes de l'agent très longues et bureau plein : rien n'est coupé", async () => {
    const own = "x".repeat(20_000);
    const full = Array.from({ length: 20 }, (_, index) => `${index}`.padEnd(500, "y"));
    const { promptSent } = await setup({
      offices: [tech({ guidelines: guidelines(...full) })],
      agents: [ada({ systemPrompt: own })],
      tasks: [task()],
    });
    const lines = full.map((text, index) => `${index + 1}. ${text}`);
    expect(await promptSent()).toBe(`${block(...lines)}\n\n${own}`);
  });
});

describe("ClaimTasksForDispatch : consignes du bureau dans un workflow (#445)", () => {
  it("chaque étape, travail puis relecture, reçoit celles du bureau de son agent", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [tech(), data()],
      agents: [ada(), agentFixture({ id: "rev", name: "Rev", officeId: "data" })],
      tasks: [task({ agentId: null, status: "backlog" })],
    });
    const workflow = workflowFixture({ id: "wf-1" });
    const [write, review] = workflow.steps;
    expect([write?.type, review?.type]).toEqual(["work", "check"]);
    await world.uow.run((tx) =>
      tx.workflows.save({
        ...workflow,
        steps: workflow.steps.map((step) => ({
          ...step,
          agentId: step.type === "check" ? "rev" : "ada",
        })),
      }),
    );
    const started = await new StartWorkflowRun(...world.deps).execute("task-1", {
      workflowId: "wf-1",
    });
    expect(started.ok).toBe(true);
    const claim = async () => {
      const result = await new ClaimTasksForDispatch(...world.deps).execute(5);
      if (!result.ok || !result.value[0]) throw new Error("Aucune étape à lancer.");
      return result.value[0];
    };

    const work = await claim();
    expect(work.stepKind).toBe("work");
    expect(work.agent.systemPrompt).toBe(`${TECH}\n\nTu es Ada.`);

    await new ApplyTaskLifecycleEvent(...world.deps).execute({
      type: "completed",
      taskId: "task-1",
      agentId: "ada",
      attemptId: work.attemptId,
      result: "Fait.",
      resultTruncated: false,
      usage: {
        inputTokens: 1,
        outputTokens: 1,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUsd: 0.1,
        durationMs: 10,
        numTurns: 1,
      },
    });
    const check = await claim();
    expect(check.stepKind).toBe("check");
    expect(check.agent.systemPrompt).toBe(`${block("1. Tout en SQL")}\n\nTu es Ada.`);
  });
});
