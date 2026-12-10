import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  routineFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { RoutineDraft } from "../domain/routine";
import { CreateRoutine, type CreateRoutineInput } from "./create-routine";
import { DeleteRoutine } from "./delete-routine";
import { GetRoutine } from "./get-routine";
import { GetRoutineHistory } from "./get-routine-history";
import { ListRoutines } from "./list-routines";
import { RunRoutineNow } from "./run-routine-now";
import { ReviseRoutine } from "./revise-routine";

const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
const NOW = utc(2025, 1, 1, 12); // mercredi

const input = (override: Partial<CreateRoutineInput> = {}): CreateRoutineInput => ({
  title: "Rapport hebdomadaire",
  description: "Prépare le rapport.",
  assignee: { kind: "agent", agentId: "agent-1" },
  schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
  timeZone: "Europe/Paris",
  ...override,
});

const setup = async () => {
  const world = createOrganisationWorld();
  world.clock.advance(NOW - world.clock.now());
  await world.put({
    offices: [
      officeFixture({ id: "office-1" }),
      officeFixture({ id: "office-2", slot: { x: 1, y: 0 } }),
      officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", slot: { x: 2, y: 0 } }),
    ],
    agents: [
      agentFixture({ id: "agent-1", officeId: "office-1" }),
      agentFixture({ id: "agent-free", officeId: null }),
      agentFixture({ id: "ceo", kind: "ceo", officeId: "office-ceo" }),
    ],
  });
  const wf = workflowFixture({ id: "wf-1" });
  await world.uow.run((tx) =>
    tx.workflows.save({ ...wf, steps: wf.steps.map((step) => ({ ...step, agentId: "agent-1" })) }),
  );
  return world;
};
type World = Awaited<ReturnType<typeof setup>>;

const create = async (world: World, override: Partial<CreateRoutineInput> = {}) =>
  new CreateRoutine(...world.deps).execute(input(override));
const created = async (world: World, override: Partial<CreateRoutineInput> = {}) => {
  const result = await create(world, override);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("CreateRoutine", () => {
  it("agent : le bureau de la routine est celui de l'agent", async () => {
    const world = await setup();
    const routine = await created(world);
    expect(routine).toMatchObject({
      id: "id-1",
      officeId: "office-1",
      assignee: { kind: "agent", agentId: "agent-1" },
      status: "active",
      nextDueAt: utc(2025, 1, 6, 7),
    });
    expect(world.uow.snapshot().routines).toEqual([routine]);
  });

  it("CEO : le bureau de la routine est celui du CEO", async () => {
    const world = await setup();
    expect(await created(world, { assignee: { kind: "ceo" } })).toMatchObject({
      officeId: "office-ceo",
      assignee: { kind: "ceo" },
    });
  });

  it("workflow : le bureau est à choisir, le workflow doit exister (par défaut ou de l'entreprise)", async () => {
    const world = await setup();
    const assignee = { kind: "workflow", workflowId: "wf-1" } as const;
    expect(await create(world, { assignee })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "officeId" },
    });
    expect(await create(world, { assignee, officeId: "office-9" })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "officeId" },
    });
    expect(
      await create(world, {
        assignee: { kind: "workflow", workflowId: "disparu" },
        officeId: "office-2",
      }),
    ).toMatchObject({ ok: false, error: { code: "unknown_reference", field: "assignee" } });
    expect(await created(world, { assignee, officeId: "office-2" })).toMatchObject({
      officeId: "office-2",
    });
    expect(
      await created(world, {
        assignee: { kind: "workflow", workflowId: "dev-reviewed" },
        officeId: "office-2",
      }),
    ).toMatchObject({ assignee: { workflowId: "dev-reviewed" } });
  });

  it("refuse un agent inconnu, sans bureau, le CEO désigné comme agent, ou d'un autre bureau", async () => {
    const world = await setup();
    expect(await create(world, { assignee: { kind: "agent", agentId: "nul" } })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "assignee" },
    });
    expect(
      await create(world, { assignee: { kind: "agent", agentId: "agent-free" } }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "assignee" } });
    expect(await create(world, { assignee: { kind: "agent", agentId: "ceo" } })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "assignee" },
    });
    expect(await create(world, { officeId: "office-2" })).toMatchObject({
      ok: false,
      error: { code: "agent_not_in_office" },
    });
  });

  it("applique les règles du domaine (planning, fuseau, fin) et n'écrit rien en cas d'erreur", async () => {
    const world = await setup();
    expect(
      await create(world, { schedule: { kind: "cron", expression: "*/5 * * * *" } }),
    ).toMatchObject({ ok: false, error: { field: "schedule" } });
    expect(await create(world, { timeZone: "Nope/Nope" })).toMatchObject({
      ok: false,
      error: { field: "timeZone" },
    });
    expect(await create(world, { endsAt: NOW })).toMatchObject({
      ok: false,
      error: { field: "endsAt" },
    });
    expect(world.uow.snapshot().routines).toEqual([]);
  });
});

describe("ReviseRoutine", () => {
  it("met en pause puis reprend : la reprise ne rattrape rien", async () => {
    const world = await setup();
    await created(world);
    const revise = new ReviseRoutine(world.uow, world.ids, world.clock);
    expect(await revise.execute("id-1", { status: "paused" })).toMatchObject({
      ok: true,
      value: { status: "paused" },
    });
    world.clock.advance(20 * 24 * 3_600_000); // le 21 janvier
    expect(await revise.execute("id-1", { status: "active" })).toMatchObject({
      ok: true,
      value: { status: "active", nextDueAt: utc(2025, 1, 27, 7) },
    });
  });

  it("modifie le titre et le planning (prochaine échéance recalculée), revalidé", async () => {
    const world = await setup();
    await created(world);
    const revise = new ReviseRoutine(world.uow, world.ids, world.clock);
    expect(
      await revise.execute("id-1", {
        title: "Veille",
        schedule: { kind: "daily", time: { hour: 9, minute: 0 } },
      }),
    ).toMatchObject({ ok: true, value: { title: "Veille", nextDueAt: utc(2025, 1, 2, 8) } });
    expect(await revise.execute("id-1", { timeZone: "Nope/Nope" })).toMatchObject({
      ok: false,
      error: { field: "timeZone" },
    });
    expect(world.uow.snapshot().routines[0]?.title).toBe("Veille");
  });

  it("change de destinataire (le bureau suit) et refuse un destinataire inconnu", async () => {
    const world = await setup();
    await created(world);
    const revise = new ReviseRoutine(world.uow, world.ids, world.clock);
    expect(await revise.execute("id-1", { assignee: { kind: "ceo" } })).toMatchObject({
      ok: true,
      value: { assignee: { kind: "ceo" }, officeId: "office-ceo" },
    });
    expect(
      await revise.execute("id-1", { assignee: { kind: "agent", agentId: "nul" } }),
    ).toMatchObject({ ok: false, error: { code: "unknown_reference" } });
  });

  it("404 sur une routine inconnue ; verrouille la ligne", async () => {
    const world = await setup();
    expect(
      await new ReviseRoutine(world.uow, world.ids, world.clock).execute("nul", { title: "x" }),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("DeleteRoutine", () => {
  it("supprime la routine ; ses tâches survivent, détachées", async () => {
    const world = await setup();
    await created(world);
    await world.put({
      tasks: [
        taskFixture({
          id: "t1",
          routine: { routineId: "id-1", dueAt: 5, manual: false },
        }),
      ],
    });
    expect(await new DeleteRoutine(world.uow).execute("id-1")).toEqual({
      ok: true,
      value: undefined,
    });
    expect(world.uow.snapshot().routines).toEqual([]);
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ id: "t1", routine: null });
    expect(await new DeleteRoutine(world.uow).execute("id-1")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("ListRoutines et GetRoutine", () => {
  it("donne les trois prochaines exécutions d'une routine active, aucune pour une routine en pause", async () => {
    const world = await setup();
    await created(world);
    await created(world, { title: "En pause" });
    await new ReviseRoutine(world.uow, world.ids, world.clock).execute("id-2", {
      status: "paused",
    });
    const result = await new ListRoutines(world.uow, world.clock).execute();
    expect(result.ok && result.value.map((view) => view.nextRuns)).toEqual([
      [utc(2025, 1, 6, 7), utc(2025, 1, 13, 7), utc(2025, 1, 20, 7)],
      [],
    ]);
  });

  it("le dernier résultat : tâche à valider, ou échéance sautée plus récente", async () => {
    const world = await setup();
    await created(world);
    await world.put({
      tasks: [
        taskFixture({
          id: "t1",
          status: "review",
          routine: { routineId: "id-1", dueAt: utc(2025, 1, 6, 7), manual: false },
        }),
      ],
    });
    const get = new GetRoutine(world.uow, world.clock);
    expect(await get.execute("id-1")).toMatchObject({
      ok: true,
      value: { lastResult: { kind: "to_validate", dueAt: utc(2025, 1, 6, 7) } },
    });
    await world.uow.run((tx) =>
      tx.routines.recordSkip("id-1", {
        dueAt: utc(2025, 1, 13, 7),
        reason: "computer_off",
        missedCount: 1,
      }),
    );
    expect(await get.execute("id-1")).toMatchObject({
      value: { lastResult: { kind: "skipped_computer_off" } },
    });
    expect(await get.execute("inconnue")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("sans exécution : pas de dernier résultat", async () => {
    const world = await setup();
    await created(world);
    const result = await new ListRoutines(world.uow, world.clock).execute();
    expect(result.ok && result.value[0]?.lastResult).toBeNull();
  });
});

describe("GetRoutineHistory", () => {
  it("mêle tâches et échéances sautées, la plus récente d'abord, bornées par `limit`", async () => {
    const world = await setup();
    await created(world);
    await world.put({
      tasks: [
        taskFixture({ id: "t1", routine: { routineId: "id-1", dueAt: 100, manual: false } }),
        taskFixture({ id: "t3", routine: { routineId: "id-1", dueAt: 300, manual: true } }),
      ],
    });
    await world.uow.run((tx) =>
      tx.routines.recordSkip("id-1", { dueAt: 200, reason: "previous_running", missedCount: 1 }),
    );
    const history = new GetRoutineHistory(world.uow);
    const all = await history.execute("id-1", 10);
    expect(all.ok && all.value.map((entry) => [entry.kind, entry.dueAt])).toEqual([
      ["task", 300],
      ["skipped", 200],
      ["task", 100],
    ]);
    const some = await history.execute("id-1", 2);
    expect(some.ok && some.value).toHaveLength(2);
    expect(await history.execute("nul", 10)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("RunRoutineNow (« Lancer une fois pour essayer »)", () => {
  it("crée une tâche tout de suite, marquée manuelle, sans toucher à la prochaine échéance", async () => {
    const world = await setup();
    const routine = await created(world);
    const result = await new RunRoutineNow(...world.deps).execute("id-1");
    expect(result).toMatchObject({
      ok: true,
      value: {
        title: "Rapport hebdomadaire",
        status: "todo",
        agentId: "agent-1",
        routine: { routineId: "id-1", dueAt: NOW, manual: true },
      },
    });
    expect(world.uow.snapshot().routines[0]?.nextDueAt).toBe(routine.nextDueAt);
  });

  it("peut être relancée même si l'essai précédent n'est pas fini, et même en pause", async () => {
    const world = await setup();
    await created(world);
    await new ReviseRoutine(world.uow, world.ids, world.clock).execute("id-1", {
      status: "paused",
    });
    const run = new RunRoutineNow(...world.deps);
    expect((await run.execute("id-1")).ok).toBe(true);
    const second = await run.execute("id-1");
    expect(second.ok).toBe(true);
    expect(world.uow.snapshot().tasks).toHaveLength(2);
  });

  it("404 si la routine n'existe pas ; 422 si le destinataire n'est plus disponible", async () => {
    const world = await setup();
    const run = new RunRoutineNow(...world.deps);
    expect(await run.execute("nul")).toMatchObject({ ok: false, error: { code: "not_found" } });
    await world.uow.run((tx) =>
      tx.routines.save(
        routineFixture({
          id: "r-wf",
          officeId: "office-1",
          assignee: { kind: "workflow", workflowId: "disparu" },
        }),
      ),
    );
    expect(await run.execute("r-wf")).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "assignee" },
    });
    expect(world.uow.snapshot().tasks).toEqual([]);
  });

  it("un workflow est lancé comme pour une exécution planifiée", async () => {
    const world = await setup();
    await created(world, {
      assignee: { kind: "workflow", workflowId: "wf-1" },
      officeId: "office-2",
    });
    const result = await new RunRoutineNow(...world.deps).execute("id-1");
    expect(result).toMatchObject({
      ok: true,
      value: { status: "in_progress", agentId: "agent-1" },
    });
    expect(world.uow.snapshot().workflowRuns).toHaveLength(1);
  });
});
