import { describe, expect, it } from "vitest";
import type {
  OrganisationStore,
  OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";
import type { Routine } from "@/features/organisation/domain/routine";
import { agentFixture, officeFixture, routineFixture, taskFixture } from "./organisation-fixtures";
import { uid } from "./organisation-repository-contract";

const office = (override = {}) => officeFixture({ id: uid("office-1"), ...override });
const agent = (override = {}) =>
  agentFixture({ id: uid("agent-1"), officeId: uid("office-1"), ...override });
const routine = (override: Partial<Routine> = {}): Routine =>
  routineFixture({
    id: uid("routine-1"),
    officeId: uid("office-1"),
    assignee: { kind: "agent", agentId: uid("agent-1") },
    ...override,
  });
const task = (override = {}) =>
  taskFixture({
    id: uid("task-1"),
    officeId: uid("office-1"),
    agentId: uid("agent-1"),
    ...override,
  });
const link = (dueAt: number, routineId = uid("routine-1")) => ({
  routineId,
  dueAt,
  manual: false,
});

type Factory = () => OrganisationUnitOfWork | Promise<OrganisationUnitOfWork>;

/**
 * Contrat du dépôt des routines (#122), des échéances sautées et du lien tâche → routine : joué contre
 * le faux en mémoire ET contre Drizzle/PGlite.
 */
export function describeRoutineRepositoryContract(name: string, create: Factory): void {
  describe(`contrat des routines : ${name}`, () => {
    const seeded = async () => {
      const uow = await create();
      await uow.run(async (tx) => {
        await tx.offices.save(office());
        await tx.agents.save(agent());
      });
      return uow;
    };

    it("enregistre, relit, met à jour et supprime une routine", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines }) => {
        expect(await routines.get(uid("routine-1"))).toBeNull();
        await routines.save(routine());
        expect(await routines.get(uid("routine-1"))).toEqual(routine());
        await routines.save(routine({ title: "Autre", status: "paused", updatedAt: 9 }));
        expect(await routines.getForUpdate(uid("routine-1"))).toMatchObject({
          title: "Autre",
          status: "paused",
          updatedAt: 9,
        });
        await routines.delete(uid("routine-1"));
        expect(await routines.get(uid("routine-1"))).toBeNull();
      });
    });

    it("conserve destinataire (agent, CEO, workflow), planning, fin et politique (aller-retour)", async () => {
      const uow = await seeded();
      const variants: Partial<Routine>[] = [
        {
          id: uid("r-ceo"),
          assignee: { kind: "ceo" },
          schedule: { kind: "daily", time: { hour: 7, minute: 5 } },
        },
        {
          id: uid("r-wf"),
          assignee: { kind: "workflow", workflowId: "default-review" },
          schedule: { kind: "monthly", dayOfMonth: 31, time: { hour: 0, minute: 0 } },
          endsAt: 5_000_000,
          missedPolicy: "skip",
        },
        {
          id: uid("r-cron"),
          schedule: { kind: "cron", expression: "*/15 9-17 * * 1-5" },
          nextDueAt: null,
        },
        { id: uid("r-once"), schedule: { kind: "once", at: 2_000_000 }, nextDueAt: 2_000_000 },
      ];
      await uow.run(async ({ routines }) => {
        for (const [index, variant] of variants.entries()) {
          await routines.save(routine({ createdAt: 10 + index, ...variant }));
        }
        const read = await routines.list();
        expect(read.map((item) => item.id)).toEqual(variants.map((v) => v.id));
        for (const [index, variant] of variants.entries()) {
          expect(read[index]).toEqual(routine({ createdAt: 10 + index, ...variant }));
        }
      });
    });

    it("listDue : actives dont la prochaine échéance est arrivée, la plus ancienne d'abord", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines }) => {
        await routines.save(routine({ id: uid("late"), nextDueAt: 300, createdAt: 1 }));
        await routines.save(routine({ id: uid("early"), nextDueAt: 100, createdAt: 2 }));
        await routines.save(routine({ id: uid("future"), nextDueAt: 900, createdAt: 3 }));
        await routines.save(
          routine({ id: uid("paused"), nextDueAt: 50, status: "paused", createdAt: 4 }),
        );
        await routines.save(routine({ id: uid("done"), nextDueAt: null, createdAt: 5 }));
        expect((await routines.listDue(300)).map((r) => r.id)).toEqual([uid("early"), uid("late")]);
        expect(await routines.listDue(99)).toEqual([]);
      });
    });

    it("lie une tâche à sa routine et à son échéance (aller-retour), listByRoutine du plus récent au plus ancien", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines, tasks }) => {
        await routines.save(routine());
        await tasks.save(task({ id: uid("t1"), routine: link(100), createdAt: 1 }));
        await tasks.save(task({ id: uid("t2"), routine: link(300), createdAt: 2 }));
        await tasks.save(
          task({ id: uid("t3"), routine: { ...link(200), manual: true }, createdAt: 3 }),
        );
        await tasks.save(task({ id: uid("t4"), routine: null, createdAt: 4 }));
        expect(await tasks.get(uid("t3"))).toMatchObject({
          routine: { routineId: uid("routine-1"), dueAt: 200, manual: true },
        });
        expect(await tasks.get(uid("t4"))).toMatchObject({ routine: null });
        expect((await tasks.listByRoutine(uid("routine-1"), 10)).map((t) => t.id)).toEqual([
          uid("t2"),
          uid("t3"),
          uid("t1"),
        ]);
        expect(await tasks.listByRoutine(uid("routine-1"), 2)).toHaveLength(2);
      });
    });

    it("une échéance ne crée jamais deux tâches (unicité routine + échéance)", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines, tasks }) => {
        await routines.save(routine());
        await tasks.save(task({ id: uid("t1"), routine: link(100) }));
      });
      await expect(
        uow.run(({ tasks }) => tasks.save(task({ id: uid("t2"), routine: link(100) }))),
      ).rejects.toThrow();
      await uow.run(async ({ tasks }) => {
        await tasks.save(task({ id: uid("t2"), routine: link(101) }));
        // Une même tâche enregistrée de nouveau (mise à jour) n'est pas un doublon.
        await tasks.save(task({ id: uid("t2"), routine: link(101), title: "Modifiée" }));
      });
    });

    it("refuse une tâche liée à une routine inconnue", async () => {
      const uow = await seeded();
      await expect(
        uow.run(({ tasks }) => tasks.save(task({ routine: link(100, uid("inconnue")) }))),
      ).rejects.toThrow();
    });

    it("détacher puis supprimer une routine garde ses tâches (sans lien) et supprime ses échéances sautées", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines, tasks }) => {
        await routines.save(routine());
        await tasks.save(task({ routine: link(100) }));
        await routines.recordSkip(uid("routine-1"), {
          dueAt: 200,
          reason: "computer_off",
          missedCount: 2,
        });
        await tasks.detachRoutine(uid("routine-1"));
        await routines.delete(uid("routine-1"));
        expect(await tasks.get(uid("task-1"))).toMatchObject({ routine: null });
        expect(await routines.get(uid("routine-1"))).toBeNull();
        expect(await routines.listSkips(uid("routine-1"), 10)).toEqual([]);
      });
    });

    it("supprimer une routine dont une tâche dépend encore est refusé (pas de cascade cachée)", async () => {
      const uow = await seeded();
      await expect(
        uow.run(async ({ routines, tasks }) => {
          await routines.save(routine());
          await tasks.save(task({ routine: link(100) }));
          await routines.delete(uid("routine-1"));
        }),
      ).rejects.toThrow();
    });

    it("listByOffice et listByAssignedAgent : celles du bureau ou de l'agent, dans l'ordre de création", async () => {
      const uow = await seeded();
      await uow.run(async ({ offices, agents, routines }) => {
        await offices.save(office({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
        await agents.save(agent({ id: uid("agent-2"), officeId: uid("office-2") }));
        await routines.save(routine({ id: uid("a"), createdAt: 2 }));
        await routines.save(
          routine({
            id: uid("b"),
            createdAt: 1,
            assignee: { kind: "workflow", workflowId: "wf" },
          }),
        );
        await routines.save(
          routine({
            id: uid("c"),
            createdAt: 3,
            officeId: uid("office-2"),
            assignee: { kind: "agent", agentId: uid("agent-2") },
          }),
        );
        expect((await routines.listByOffice(uid("office-1"))).map((r) => r.id)).toEqual([
          uid("b"),
          uid("a"),
        ]);
        expect((await routines.listByAssignedAgent(uid("agent-1"))).map((r) => r.id)).toEqual([
          uid("a"),
        ]);
        expect(await routines.listByAssignedAgent(uid("agent-2"))).toHaveLength(1);
        expect(await routines.listByOffice(uid("absent"))).toEqual([]);
      });
    });

    it("mergeSkip : l'échéance sautée précédente devient la nouvelle, avec son compte", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines }) => {
        await routines.save(routine());
        await routines.recordSkip(uid("routine-1"), {
          dueAt: 100,
          reason: "computer_off",
          missedCount: 3,
        });
        await routines.mergeSkip(uid("routine-1"), 100, {
          dueAt: 200,
          reason: "computer_off",
          missedCount: 4,
        });
        expect(await routines.listSkips(uid("routine-1"), 10)).toEqual([
          { dueAt: 200, reason: "computer_off", missedCount: 4 },
        ]);
      });
    });

    it("trace les échéances sautées : la plus récente d'abord, sans doublon", async () => {
      const uow = await seeded();
      await uow.run(async ({ routines }) => {
        await routines.save(routine());
        expect(await routines.latestSkip(uid("routine-1"))).toBeNull();
        await routines.recordSkip(uid("routine-1"), {
          dueAt: 100,
          reason: "computer_off",
          missedCount: 3,
        });
        await routines.recordSkip(uid("routine-1"), {
          dueAt: 200,
          reason: "previous_running",
          missedCount: 1,
        });
        // Rejouée (même échéance) : sans effet.
        await routines.recordSkip(uid("routine-1"), {
          dueAt: 200,
          reason: "previous_running",
          missedCount: 1,
        });
        expect(await routines.listSkips(uid("routine-1"), 10)).toEqual([
          { dueAt: 200, reason: "previous_running", missedCount: 1 },
          { dueAt: 100, reason: "computer_off", missedCount: 3 },
        ]);
        expect(await routines.latestSkip(uid("routine-1"))).toEqual({
          dueAt: 200,
          reason: "previous_running",
          missedCount: 1,
        });
        expect(await routines.listSkips(uid("routine-1"), 1)).toHaveLength(1);
      });
    });

    it("congédier un agent encore assigné à une routine est refusé (le cas d'usage supprime d'abord)", async () => {
      const uow = await seeded();
      await expect(
        uow.run(async ({ routines, agents }) => {
          await routines.save(routine());
          await agents.delete(uid("agent-1"));
        }),
      ).rejects.toThrow();
    });

    it("fermer un bureau qui a encore une routine est refusé (le cas d'usage supprime d'abord)", async () => {
      const uow = await create();
      await expect(
        uow.run(async ({ offices, routines }) => {
          await offices.save(office());
          await routines.save(
            routine({
              assignee: { kind: "workflow", workflowId: "wf" },
              officeId: uid("office-1"),
            }),
          );
          await offices.delete(uid("office-1"));
        }),
      ).rejects.toThrow();
    });

    it("refuse une routine d'un bureau ou d'un agent inexistant (filet d'intégrité)", async () => {
      const uow = await create();
      await expect(uow.run(({ routines }) => routines.save(routine()))).rejects.toThrow();
    });
  });
}

/** Une entreprise ne voit jamais les routines, échéances sautées et liens d'une autre. */
export function describeRoutineIsolationContract(
  name: string,
  create: () =>
    | { store: OrganisationStore; companyA: string; companyB: string }
    | Promise<{
        store: OrganisationStore;
        companyA: string;
        companyB: string;
      }>,
): void {
  describe(`isolation des routines : ${name}`, () => {
    it("B ne voit rien des routines de A", async () => {
      const { store, companyA, companyB } = await create();
      await store.forCompany(companyA).run(async (tx) => {
        await tx.offices.save(office());
        await tx.agents.save(agent());
        await tx.routines.save(routine());
        await tx.tasks.save(task({ routine: link(100) }));
        await tx.routines.recordSkip(uid("routine-1"), {
          dueAt: 50,
          reason: "computer_off",
          missedCount: 1,
        });
      });
      await store.forCompany(companyB).run(async ({ routines, tasks }) => {
        expect(await routines.get(uid("routine-1"))).toBeNull();
        expect(await routines.getForUpdate(uid("routine-1"))).toBeNull();
        expect(await routines.list()).toEqual([]);
        expect(await routines.listDue(4_000_000_000_000)).toEqual([]);
        expect(await routines.listSkips(uid("routine-1"), 10)).toEqual([]);
        expect(await routines.latestSkip(uid("routine-1"))).toBeNull();
        expect(await tasks.listByRoutine(uid("routine-1"), 10)).toEqual([]);
        // Supprimer l'identifiant d'une autre entreprise n'a aucun effet.
        await routines.delete(uid("routine-1"));
      });
      expect(
        await store.forCompany(companyA).run(({ routines }) => routines.get(uid("routine-1"))),
      ).not.toBeNull();
    });
  });
}
