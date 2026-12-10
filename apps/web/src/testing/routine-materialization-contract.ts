import { describe, expect, it } from "vitest";
import { ClaimTasksForDispatch } from "@/features/organisation/application/claim-tasks-for-dispatch";
import type {
  Clock,
  IdGenerator,
  OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";
import { ReconcileRunningTasks } from "@/features/organisation/application/reconcile-running-tasks";
import { createRoutine, type RoutineDraft } from "@/features/organisation/domain/routine";
import { agentFixture, officeFixture } from "./organisation-fixtures";
import { uid } from "./organisation-repository-contract";

const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
const CREATED_AT = utc(2025, 1, 1, 12);
const MONDAY_6 = utc(2025, 1, 6, 7);
const MONDAY_20 = utc(2025, 1, 20, 7);

/** Horloge réglable : les tests déplacent « maintenant » entre deux appels. */
class SettableClock implements Clock {
  constructor(public current: number) {}
  now(): number {
    return this.current;
  }
}

export interface MaterializationEnvironment {
  readonly uow: OrganisationUnitOfWork;
  readonly ids: IdGenerator;
}

/**
 * Matérialisation des routines (#122) sur un vrai stockage : appels concurrents de `dispatch` et de
 * `reconcile` sans doublon, ordinateur éteint pendant trois échéances (une seule exécution, ou
 * aucune selon la politique), idempotence. Jouée contre Drizzle/PGlite et, en opt-in, contre
 * Postgres réel (où les verrous sont réellement concurrents).
 */
export function describeRoutineMaterializationContract(
  name: string,
  create: () => MaterializationEnvironment | Promise<MaterializationEnvironment>,
): void {
  describe(`matérialisation des routines : ${name}`, () => {
    const setup = async (draft: Partial<RoutineDraft> = {}) => {
      const { uow, ids } = await create();
      const clock = new SettableClock(CREATED_AT);
      await uow.run(async (tx) => {
        await tx.offices.save(officeFixture({ id: uid("office-1") }));
        await tx.agents.save(agentFixture({ id: uid("agent-1"), officeId: uid("office-1") }));
        const routine = createRoutine(
          { id: uid("routine-1"), now: CREATED_AT },
          {
            title: "Rapport hebdomadaire",
            description: "Prépare le rapport.",
            officeId: uid("office-1"),
            assignee: { kind: "agent", agentId: uid("agent-1") },
            schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
            timeZone: "Europe/Paris",
            ...draft,
          },
        );
        if (!routine.ok) throw new Error(routine.error.message);
        await tx.routines.save(routine.value);
      });
      const dispatch = () => new ClaimTasksForDispatch(uow, ids, clock).execute(5);
      const reconcile = () => new ReconcileRunningTasks(uow, ids, clock).execute({ alive: [] });
      const tasks = () => uow.run((tx) => tx.tasks.listByRoutine(uid("routine-1"), 50));
      return { uow, clock, dispatch, reconcile, tasks };
    };

    it("appels concurrents (plusieurs onglets) : une seule tâche par échéance", async () => {
      const { clock, dispatch, reconcile, tasks } = await setup();
      clock.current = MONDAY_6 + 20_000;
      const results = await Promise.all([
        dispatch(),
        reconcile(),
        dispatch(),
        dispatch(),
        reconcile(),
        dispatch(),
        reconcile(),
        dispatch(),
      ]);
      expect(results.every((result) => result.ok)).toBe(true);
      expect(await tasks()).toHaveLength(1);
    });

    it("ordinateur éteint pendant trois échéances : une seule exécution, la plus récente", async () => {
      const { uow, clock, dispatch, tasks } = await setup();
      clock.current = MONDAY_20 + 3 * 3_600_000;
      await Promise.all([dispatch(), dispatch()]);
      await dispatch();
      const created = await tasks();
      expect(created).toHaveLength(1);
      expect(created[0]?.routine).toEqual({
        routineId: uid("routine-1"),
        dueAt: MONDAY_20,
        manual: false,
      });
      const routine = await uow.run((tx) => tx.routines.get(uid("routine-1")));
      expect(routine?.nextDueAt).toBe(utc(2025, 1, 27, 7));
    });

    it("politique « ignorer » : aucune exécution, une trace « ordinateur éteint »", async () => {
      const { uow, clock, dispatch, tasks } = await setup({ missedPolicy: "skip" });
      clock.current = MONDAY_20 + 3 * 3_600_000;
      await Promise.all([dispatch(), dispatch()]);
      expect(await tasks()).toEqual([]);
      expect(await uow.run((tx) => tx.routines.listSkips(uid("routine-1"), 10))).toEqual([
        { dueAt: MONDAY_20, reason: "computer_off", missedCount: 3 },
      ]);
    });

    it("rappeler la répartition ne recrée rien (idempotent), la semaine suivante crée la suivante", async () => {
      const { uow, clock, dispatch, tasks } = await setup();
      clock.current = MONDAY_6 + 20_000;
      await dispatch();
      await dispatch();
      expect(await tasks()).toHaveLength(1);
      await uow.run(async (tx) => {
        const [first] = await tx.tasks.listByRoutine(uid("routine-1"), 1);
        await tx.tasks.save({ ...first!, status: "done" });
      });
      clock.current = utc(2025, 1, 13, 7) + 20_000;
      await Promise.all([dispatch(), dispatch()]);
      expect((await tasks()).map((task) => task.routine?.dueAt)).toEqual([
        utc(2025, 1, 13, 7),
        MONDAY_6,
      ]);
    });
  });
}
