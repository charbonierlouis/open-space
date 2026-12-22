import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { createRoutine, routineLastResult, type RoutineDraft } from "../domain/routine";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { materializeDueRoutines } from "./materialize-routines";
import { ReconcileRunningTasks } from "./reconcile-running-tasks";
import { StopWorkflowRun } from "./stop-workflow-run";

const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
const DAY = 24 * 3_600_000;

/** Chaque lundi à 8:00 (Paris) pour `agent-1`, créée le mercredi 1er janvier 2025 à 12:00 UTC. */
const CREATED_AT = utc(2025, 1, 1, 12);
const MONDAY_6 = utc(2025, 1, 6, 7);
const MONDAY_13 = utc(2025, 1, 13, 7);
const MONDAY_20 = utc(2025, 1, 20, 7);

const mondayDraft = (override: Partial<RoutineDraft> = {}): RoutineDraft => ({
  title: "Rapport hebdomadaire",
  description: "Prépare le rapport de la semaine.",
  officeId: "office-1",
  assignee: { kind: "agent", agentId: "agent-1" },
  schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
  timeZone: "Europe/Paris",
  ...override,
});

const setup = async (draft: Partial<RoutineDraft> = {}) => {
  const world = createOrganisationWorld();
  world.clock.advance(CREATED_AT - world.clock.now());
  await world.put({
    offices: [
      officeFixture({ id: "office-1" }),
      officeFixture({
        id: "office-ceo",
        kind: "ceo",
        workingDirectory: "",
        slot: { x: 1, y: 0 },
      }),
    ],
    agents: [
      agentFixture({ id: "agent-1" }),
      agentFixture({ id: "ceo", kind: "ceo", officeId: "office-ceo" }),
    ],
  });
  const routine = createRoutine({ id: "routine-1", now: CREATED_AT }, mondayDraft(draft));
  if (!routine.ok) throw new Error(routine.error.message);
  await world.uow.run((tx) => tx.routines.save(routine.value));
  return world;
};
type World = Awaited<ReturnType<typeof setup>>;

const goTo = (world: World, instant: number) => world.clock.advance(instant - world.clock.now());

const dispatch = async (world: World) => {
  const result = await new ClaimTasksForDispatch(...world.deps).execute(5);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const routineTasks = (world: World) =>
  world.uow.snapshot().tasks.filter((task) => task.routine !== null);

describe("matérialisation des routines dans la répartition (#122)", () => {
  it("avant l'échéance : aucune tâche", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 - 60_000);
    await dispatch(world);
    expect(routineTasks(world)).toEqual([]);
  });

  it("chaque lundi à 8:00 crée une tâche par semaine pour l'agent choisi, et elle est répartie", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    const assignments = await dispatch(world);
    expect(routineTasks(world)).toMatchObject([
      {
        title: "Rapport hebdomadaire",
        description: "Prépare le rapport de la semaine.",
        status: "todo",
        agentId: "agent-1",
        officeId: "office-1",
        routine: { routineId: "routine-1", dueAt: MONDAY_6, manual: false },
      },
    ]);
    // La tâche suit le parcours normal : réservée dès ce passage.
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({ taskId: routineTasks(world)[0]?.id });
    expect(world.uow.snapshot().activity.map((entry) => entry.kind)).toEqual([
      "task.created",
      "task.assigned",
    ]);
    expect(world.uow.snapshot().routines[0]?.nextDueAt).toBe(MONDAY_13);
  });

  it("est idempotente : rappeler la répartition ne recrée rien", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    await dispatch(world);
    await dispatch(world);
    expect(routineTasks(world)).toHaveLength(1);
  });

  it("une semaine plus tard : une seconde tâche (la première étant terminée)", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    await world.uow.run(async (tx) => {
      const [first] = routineTasks(world);
      await tx.tasks.save({ ...first!, status: "done" });
    });
    goTo(world, MONDAY_13 + 20_000);
    await dispatch(world);
    expect(routineTasks(world).map((task) => task.routine?.dueAt)).toEqual([MONDAY_6, MONDAY_13]);
  });

  it("ordinateur éteint pendant trois échéances : une seule exécution à son retour", async () => {
    const world = await setup();
    goTo(world, MONDAY_20 + 3 * 3_600_000); // retour le 20 janvier à 11:00 UTC
    await dispatch(world);
    await dispatch(world);
    expect(routineTasks(world)).toHaveLength(1);
    expect(routineTasks(world)[0]?.routine?.dueAt).toBe(MONDAY_20);
    expect(world.uow.snapshot().routines[0]?.nextDueAt).toBe(utc(2025, 1, 27, 7));
  });

  it("politique « ignorer » : aucune exécution, l'échéance sautée est tracée comme dernier résultat", async () => {
    const world = await setup({ missedPolicy: "skip" });
    goTo(world, MONDAY_20 + 3 * 3_600_000);
    await dispatch(world);
    expect(routineTasks(world)).toEqual([]);
    const { routines, routineSkips } = world.uow.snapshot();
    expect(routineSkips).toEqual([
      { routineId: "routine-1", dueAt: MONDAY_20, reason: "computer_off", missedCount: 3 },
    ]);
    expect(routines[0]?.nextDueAt).toBe(utc(2025, 1, 27, 7));
    expect(routineLastResult(null, routineSkips[0] ?? null)).toEqual({
      kind: "skipped_computer_off",
      dueAt: MONDAY_20,
    });
  });

  it("plusieurs onglets : des appels concurrents ne créent qu'une tâche", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    const reconcile = () => new ReconcileRunningTasks(...world.deps).execute({ alive: [] });
    await Promise.all([
      dispatch(world),
      dispatch(world),
      reconcile(),
      dispatch(world),
      reconcile(),
    ]);
    expect(routineTasks(world)).toHaveLength(1);
  });

  it("la réconciliation matérialise aussi, sous le verrou de répartition", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    const locks: string[] = [];
    const result = await new ReconcileRunningTasks(
      recordLocks(world.uow, locks),
      world.ids,
      world.clock,
    ).execute({ alive: [] });
    expect(result.ok).toBe(true);
    expect(locks[0]).toBe("dispatch");
    expect(routineTasks(world)).toHaveLength(1);
  });

  it("la répartition pose le verrou avant de lire les routines", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    const locks: string[] = [];
    await new ClaimTasksForDispatch(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      5,
    );
    expect(locks.slice(0, 2)).toEqual(["dispatch", "routine:routine-1"]);
  });

  it("exécution précédente pas finie : pas de nouvelle tâche, l'échéance sautée est tracée", async () => {
    const world = await setup();
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    goTo(world, MONDAY_13 + 20_000);
    await dispatch(world);
    expect(routineTasks(world)).toHaveLength(1);
    expect(world.uow.snapshot().routineSkips).toEqual([
      { routineId: "routine-1", dueAt: MONDAY_13, reason: "previous_running", missedCount: 1 },
    ]);
    // Dès qu'elle est « à valider », la suivante part.
    await world.uow.run(async (tx) => {
      await tx.tasks.save({ ...routineTasks(world)[0]!, status: "review" });
    });
    goTo(world, MONDAY_20 + 20_000);
    await dispatch(world);
    expect(routineTasks(world).map((task) => task.routine?.dueAt)).toEqual([MONDAY_6, MONDAY_20]);
  });

  describe("workflow de l'exécution précédente en pause", () => {
    const pausedSetup = async () => {
      const world = await setup();
      // L'exécution du lundi 6 existe déjà : la routine a avancé à l'échéance suivante.
      await world.uow.run(async (tx) => {
        const routine = (await tx.routines.get("routine-1"))!;
        await tx.routines.save({ ...routine, nextDueAt: MONDAY_13 });
      });
      await world.put({
        tasks: [
          taskFixture({
            id: "t-paused",
            status: "in_progress",
            agentId: "agent-1",
            routine: { routineId: "routine-1", dueAt: MONDAY_6, manual: false },
          }),
        ],
        workflowRuns: [
          workflowRunFixture({
            id: "run-paused",
            taskId: "t-paused",
            status: "paused",
            pauseMessage: "Agent indisponible",
          }),
        ],
      });
      return world;
    };

    it("l'échéance est sautée avec le motif « previous_paused », sans nouvelle tâche", async () => {
      const world = await pausedSetup();
      goTo(world, MONDAY_13 + 20_000);
      await dispatch(world);
      expect(routineTasks(world)).toHaveLength(1);
      expect(world.uow.snapshot().routineSkips).toEqual([
        { routineId: "routine-1", dueAt: MONDAY_13, reason: "previous_paused", missedCount: 1 },
      ]);
      expect(world.uow.snapshot().routines[0]?.nextDueAt).toBe(MONDAY_20);
    });

    it("arrêter le workflow : l'échéance suivante crée une exécution", async () => {
      const world = await pausedSetup();
      goTo(world, MONDAY_13 + 20_000);
      await dispatch(world);
      const stopped = await new StopWorkflowRun(world.uow, world.ids, world.clock).execute(
        "t-paused",
      );
      expect(stopped.ok).toBe(true);
      goTo(world, MONDAY_20 + 20_000);
      await dispatch(world);
      expect(routineTasks(world).map((task) => task.routine?.dueAt)).toEqual([MONDAY_6, MONDAY_20]);
    });
  });

  it("une routine en pause n'est pas matérialisée ; à la reprise, rien n'est rattrapé", async () => {
    const world = await setup();
    await world.uow.run(async (tx) => {
      const routine = (await tx.routines.get("routine-1"))!;
      await tx.routines.save({ ...routine, status: "paused" });
    });
    goTo(world, MONDAY_13 + 20_000);
    await dispatch(world);
    expect(routineTasks(world)).toEqual([]);
  });

  it("une exécution unique crée sa tâche une fois, puis n'a plus d'échéance", async () => {
    const world = await setup({
      schedule: { kind: "once", at: utc(2025, 1, 3, 9) },
    });
    goTo(world, utc(2025, 1, 3, 9) + 10_000);
    await dispatch(world);
    await dispatch(world);
    expect(routineTasks(world)).toHaveLength(1);
    expect(world.uow.snapshot().routines[0]?.nextDueAt).toBeNull();
  });

  it("destinataire CEO : la tâche arrive chez le CEO, dans son bureau, en attente de sa décision", async () => {
    const world = await setup({ assignee: { kind: "ceo" }, officeId: "office-ceo" });
    goTo(world, MONDAY_6 + 20_000);
    const assignments = await dispatch(world);
    expect(routineTasks(world)).toMatchObject([
      { status: "todo", agentId: "ceo", officeId: "office-ceo" },
    ]);
    // Le CEO ne lance aucune session : rien n'est envoyé à l'ordinateur.
    expect(assignments).toEqual([]);
  });

  it("destinataire workflow : la tâche est lancée dans le workflow (première étape en attente)", async () => {
    const world = await setup({ assignee: { kind: "workflow", workflowId: "wf-1" } });
    await world.uow.run((tx) => {
      const workflow = workflowFixture({ id: "wf-1" });
      return tx.workflows.save({
        ...workflow,
        steps: workflow.steps.map((step) => ({ ...step, agentId: "agent-1" })),
      });
    });
    goTo(world, MONDAY_6 + 20_000);
    const assignments = await dispatch(world);
    expect(routineTasks(world)).toMatchObject([
      { status: "in_progress", agentId: "agent-1", routine: { dueAt: MONDAY_6 } },
    ]);
    expect(world.uow.snapshot().workflowRuns).toMatchObject([
      { workflowId: "wf-1", status: "running" },
    ]);
    expect(assignments).toHaveLength(1);
    expect(world.uow.snapshot().activity.map((entry) => entry.kind)).toContain("workflow.started");
  });

  it("workflow supprimé entre-temps : aucune tâche, l'échéance est tracée « destinataire indisponible »", async () => {
    const world = await setup({ assignee: { kind: "workflow", workflowId: "disparu" } });
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    expect(routineTasks(world)).toEqual([]);
    expect(world.uow.snapshot().routineSkips).toMatchObject([
      { dueAt: MONDAY_6, reason: "assignee_unavailable" },
    ]);
    expect(world.uow.snapshot().routines[0]?.nextDueAt).toBe(MONDAY_13);
  });

  it("workflow devenu « à réparer » (agent renvoyé) : l'échéance est tracée « destinataire indisponible » (#314)", async () => {
    const world = await setup({ assignee: { kind: "workflow", workflowId: "wf-1" } });
    await world.uow.run((tx) => {
      const workflow = workflowFixture({ id: "wf-1" });
      return tx.workflows.save({
        ...workflow,
        steps: workflow.steps.map((step, index) => ({
          ...step,
          agentId: index === 1 ? "agent-parti" : "agent-1",
        })),
      });
    });
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    expect(routineTasks(world)).toEqual([]);
    expect(world.uow.snapshot().routineSkips).toMatchObject([
      { dueAt: MONDAY_6, reason: "assignee_unavailable" },
    ]);
  });

  it("n'écrit rien quand aucune routine n'est arrivée à échéance", async () => {
    const world = await setup();
    goTo(world, CREATED_AT + DAY);
    await dispatch(world);
    expect(world.uow.snapshot().routines[0]?.updatedAt).toBe(CREATED_AT);
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("ne touche pas aux tâches saisies à la main", async () => {
    const world = await setup();
    await world.put({ tasks: [taskFixture({ id: "manual", status: "todo", agentId: "agent-1" })] });
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    expect(world.uow.snapshot().tasks.find((task) => task.id === "manual")?.routine).toBeNull();
  });
});

describe("échéance déjà matérialisée (filet de l'unicité)", () => {
  it("une tâche existe déjà pour l'échéance : la routine avance, sans exception ni doublon", async () => {
    const world = await setup();
    await world.put({
      tasks: [
        taskFixture({
          id: "t-existing",
          status: "done",
          agentId: "agent-1",
          routine: { routineId: "routine-1", dueAt: MONDAY_6, manual: false },
        }),
      ],
    });
    goTo(world, MONDAY_6 + 20_000);
    const outcome = await world.uow.run((tx) =>
      materializeDueRoutines(tx, world.ids, world.clock.now()),
    );
    expect(outcome.created).toEqual([]);
    expect(outcome.duplicates).toEqual([MONDAY_6]);
    expect(routineTasks(world)).toHaveLength(1);
    expect(world.uow.snapshot().routines[0]?.nextDueAt).toBe(MONDAY_13);
  });

  it("une exécution manuelle de la même minute ne bloque pas l'échéance", async () => {
    const world = await setup();
    await world.put({
      tasks: [
        taskFixture({
          id: "t-manual",
          status: "done",
          agentId: "agent-1",
          routine: { routineId: "routine-1", dueAt: MONDAY_6, manual: true },
        }),
      ],
    });
    goTo(world, MONDAY_6 + 20_000);
    await dispatch(world);
    expect(routineTasks(world)).toHaveLength(2);
  });
});

describe("échéances sautées consécutives", () => {
  it("deux sauts de même raison sans exécution entre eux ne font qu'une ligne", async () => {
    const world = await setup({ missedPolicy: "skip" });
    goTo(world, MONDAY_20 + 3 * 3_600_000);
    await dispatch(world);
    const MONDAY_27 = utc(2025, 1, 27, 7);
    goTo(world, MONDAY_27 + 3 * 3_600_000);
    await dispatch(world);
    expect(world.uow.snapshot().routineSkips).toEqual([
      { routineId: "routine-1", dueAt: MONDAY_27, reason: "computer_off", missedCount: 4 },
    ]);
  });

  it("une exécution entre deux sauts : ils restent distincts", async () => {
    const world = await setup({ missedPolicy: "skip" });
    goTo(world, MONDAY_20 + 3 * 3_600_000);
    await dispatch(world);
    const MONDAY_27 = utc(2025, 1, 27, 7);
    goTo(world, MONDAY_27 + 20_000);
    await dispatch(world);
    await world.uow.run(async (tx) => {
      const [run] = await tx.tasks.listByRoutine("routine-1", 1);
      if (run) await tx.tasks.save({ ...run, status: "review" });
    });
    const FEB_3 = utc(2025, 2, 3, 7);
    goTo(world, FEB_3 + 3 * 3_600_000);
    await dispatch(world);
    expect(world.uow.snapshot().routineSkips.map((skip) => skip.dueAt)).toEqual([MONDAY_20, FEB_3]);
  });

  it("des raisons différentes ne fusionnent pas", async () => {
    const world = await setup({ missedPolicy: "skip" });
    goTo(world, MONDAY_20 + 3 * 3_600_000);
    await dispatch(world);
    await world.put({
      tasks: [
        taskFixture({
          id: "t-open",
          status: "in_progress",
          agentId: "agent-1",
          routine: { routineId: "routine-1", dueAt: MONDAY_13, manual: false },
        }),
      ],
    });
    goTo(world, utc(2025, 1, 27, 7) + 20_000);
    await dispatch(world);
    expect(world.uow.snapshot().routineSkips.map((skip) => skip.reason)).toEqual([
      "computer_off",
      "previous_running",
    ]);
  });
});
