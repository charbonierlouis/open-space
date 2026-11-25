import { describe, expect, it } from "vitest";
import type { OrganisationUnitOfWork } from "@/features/organisation/application/ports";
import { activityFixture, agentFixture, officeFixture, taskFixture } from "./organisation-fixtures";

type Factory = () => OrganisationUnitOfWork | Promise<OrganisationUnitOfWork>;

const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.5,
  durationMs: 600,
  numTurns: 7,
};

/**
 * Suite de contrat des dépôts d'Organisation : jouée contre le faux en mémoire ET, à l'étape
 * infrastructure, contre Drizzle/PGlite (le faux reste ainsi fidèle). `create` renvoie une unité
 * de travail sur une base vide.
 */
export function describeOrganisationRepositoryContract(name: string, create: Factory): void {
  describe(`contrat des dépôts Organisation : ${name}`, () => {
    describe("bureaux", () => {
      it("enregistre, relit, met à jour et supprime", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          expect(await offices.get("office-1")).toBeNull();
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: "office-2", name: "Annexe", createdAt: 2 }));
          expect(await offices.get("office-1")).toEqual(officeFixture());
          await offices.save(officeFixture({ seats: 5, updatedAt: 9 }));
          expect(await offices.get("office-1")).toMatchObject({ seats: 5, updatedAt: 9 });
          expect(await offices.count()).toBe(2);
          await offices.delete("office-2");
          expect(await offices.count()).toBe(1);
        });
      });

      it("liste dans l'ordre de création", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture({ id: "b", createdAt: 2 }));
          await offices.save(officeFixture({ id: "a", createdAt: 1 }));
          await offices.save(officeFixture({ id: "c", createdAt: 3 }));
          expect((await offices.list()).map((o) => o.id)).toEqual(["a", "b", "c"]);
        });
      });

      it("getForUpdate renvoie le bureau, ou null s'il n'existe pas", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          expect(await offices.getForUpdate("office-1")).toBeNull();
          await offices.save(officeFixture());
          expect(await offices.getForUpdate("office-1")).toEqual(officeFixture());
        });
      });
    });

    describe("agents", () => {
      it("enregistre et relit un agent (outils et apparence compris)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          const agent = agentFixture({ allowedTools: ["Read", "Grep", "LS"] });
          await agents.save(agent);
          expect(await agents.get("agent-1")).toEqual(agent);
          expect(await agents.getForUpdate("agent-1")).toEqual(agent);
          expect(await agents.get("absent")).toBeNull();
          expect(await agents.getForUpdate("absent")).toBeNull();
        });
      });

      it("liste et compte par bureau, avec ou sans bureau", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: "office-2" }));
          await agents.save(agentFixture({ id: "a1", officeId: "office-1", createdAt: 1 }));
          await agents.save(agentFixture({ id: "a2", officeId: "office-2", createdAt: 2 }));
          await agents.save(agentFixture({ id: "a3", officeId: null, createdAt: 3 }));
          expect((await agents.list()).map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
          expect((await agents.list({ officeId: "office-1" })).map((a) => a.id)).toEqual(["a1"]);
          expect((await agents.list({ officeId: null })).map((a) => a.id)).toEqual(["a3"]);
          expect(await agents.countByOffice("office-1")).toBe(1);
          expect(await agents.countByOffice("office-2")).toBe(1);
        });
      });

      it("refuse un agent dans un bureau inexistant (clé étrangère)", async () => {
        const uow = await create();
        await expect(
          uow.run(({ agents }) => agents.save(agentFixture({ officeId: "absent" }))),
        ).rejects.toThrow();
      });
    });

    describe("tâches", () => {
      it("enregistre et relit une tâche (échec et consommation compris)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          const task = taskFixture({
            status: "review",
            result: "fait",
            resultTruncated: true,
            failure: { kind: "failed", reason: "max_turns", message: "trop long" },
            usage,
          });
          await tasks.save(task);
          expect(await tasks.get("task-1")).toEqual(task);
          expect(await tasks.getForUpdate("task-1")).toEqual(task);
          expect(await tasks.get("absent")).toBeNull();
          expect(await tasks.getForUpdate("absent")).toBeNull();
          await tasks.save(
            taskFixture({ id: "task-2", failure: null, usage: null, agentId: null }),
          );
          expect(await tasks.get("task-2")).toMatchObject({
            failure: null,
            usage: null,
            agentId: null,
          });
        });
      });

      it("filtre par bureau, agent et statut ; compte les tâches ouvertes", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: "office-2" }));
          await agents.save(agentFixture({ id: "a1" }));
          await agents.save(agentFixture({ id: "a2", officeId: "office-2" }));
          await tasks.save(taskFixture({ id: "t1", agentId: "a1", status: "todo", createdAt: 1 }));
          await tasks.save(
            taskFixture({ id: "t2", agentId: "a1", status: "in_progress", createdAt: 2 }),
          );
          await tasks.save(
            taskFixture({ id: "t3", agentId: "a1", status: "review", createdAt: 3 }),
          );
          await tasks.save(taskFixture({ id: "t4", agentId: "a1", status: "done", createdAt: 4 }));
          await tasks.save(
            taskFixture({ id: "t5", officeId: "office-2", agentId: "a2", createdAt: 5 }),
          );
          const ids = async (filter?: Parameters<typeof tasks.list>[0]) =>
            (await tasks.list(filter)).map((t) => t.id);
          expect(await ids()).toEqual(["t1", "t2", "t3", "t4", "t5"]);
          expect(await ids({ officeId: "office-2" })).toEqual(["t5"]);
          expect(await ids({ agentId: "a1" })).toEqual(["t1", "t2", "t3", "t4"]);
          expect(await ids({ status: "review" })).toEqual(["t3"]);
          expect(await ids({ officeId: "office-1", status: "todo" })).toEqual(["t1"]);
          expect(await tasks.countOpenByAgent("a1")).toBe(2);
          expect(await tasks.countByOffice("office-1")).toBe(4);
          await tasks.delete("t1");
          expect(await tasks.countByOffice("office-1")).toBe(3);
        });
      });

      it("refuse une tâche dans un bureau inexistant (clé étrangère)", async () => {
        const uow = await create();
        await expect(
          uow.run(({ tasks }) => tasks.save(taskFixture({ officeId: "absent", agentId: null }))),
        ).rejects.toThrow();
      });
    });

    describe("suppressions et clés étrangères", () => {
      it("supprimer un agent met à null l'agentId de ses tâches (elles survivent)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(taskFixture({ status: "done" }));
          await agents.delete("agent-1");
          expect(await agents.get("agent-1")).toBeNull();
          expect(await tasks.get("task-1")).toMatchObject({ status: "done", agentId: null });
        });
      });

      it("refuse de supprimer un bureau qui a encore des agents", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
        });
        await expect(uow.run(({ offices }) => offices.delete("office-1"))).rejects.toThrow();
      });

      it("refuse de supprimer un bureau qui a encore des tâches", async () => {
        const uow = await create();
        await uow.run(async ({ offices, tasks }) => {
          await offices.save(officeFixture());
          await tasks.save(taskFixture({ agentId: null }));
        });
        await expect(uow.run(({ offices }) => offices.delete("office-1"))).rejects.toThrow();
      });
    });

    describe("journal d'activité", () => {
      const seed = async (uow: OrganisationUnitOfWork) =>
        uow.run(async ({ activity }) => {
          await activity.append(activityFixture({ id: "e1", at: 10, officeId: "o1" }));
          await activity.append(
            activityFixture({ id: "e2", at: 20, officeId: "o1", agentId: "a1" }),
          );
          await activity.append(
            activityFixture({ id: "e3", at: 20, officeId: "o2", taskId: "t1" }),
          );
          await activity.append(activityFixture({ id: "e4", at: 30, officeId: null }));
        });

      it("liste de l'entrée la plus récente à la plus ancienne (at, puis id)", async () => {
        const uow = await create();
        await seed(uow);
        const entries = await uow.run(({ activity }) => activity.list({ limit: 10 }));
        expect(entries.map((e) => e.id)).toEqual(["e4", "e3", "e2", "e1"]);
        expect(entries[0]).toEqual(activityFixture({ id: "e4", at: 30 }));
      });

      it("filtre par bureau, agent et tâche", async () => {
        const uow = await create();
        await seed(uow);
        const ids = async (query: { officeId?: string; agentId?: string; taskId?: string }) =>
          (await uow.run(({ activity }) => activity.list({ ...query, limit: 10 }))).map(
            (e) => e.id,
          );
        expect(await ids({ officeId: "o1" })).toEqual(["e2", "e1"]);
        expect(await ids({ agentId: "a1" })).toEqual(["e2"]);
        expect(await ids({ taskId: "t1" })).toEqual(["e3"]);
      });

      it("pagine avec before (strictement plus anciennes) et limit", async () => {
        const uow = await create();
        await seed(uow);
        const page = (query: { before?: string; limit: number }) =>
          uow.run(async ({ activity }) => (await activity.list(query)).map((e) => e.id));
        expect(await page({ limit: 2 })).toEqual(["e4", "e3"]);
        expect(await page({ before: "e3", limit: 2 })).toEqual(["e2", "e1"]);
        expect(await page({ before: "e1", limit: 2 })).toEqual([]);
      });

      it("renvoie une liste vide si l'identifiant before est inconnu", async () => {
        const uow = await create();
        await seed(uow);
        expect(
          await uow.run(({ activity }) => activity.list({ before: "absent", limit: 5 })),
        ).toEqual([]);
      });
    });

    describe("unité de travail", () => {
      it("valide tout à la fin de la transaction", async () => {
        const uow = await create();
        const value = await uow.run(async ({ offices }) => {
          await offices.save(officeFixture());
          return 42;
        });
        expect(value).toBe(42);
        expect(await uow.run(({ offices }) => offices.get("office-1"))).not.toBeNull();
      });

      it("annule tout si le travail lève une erreur", async () => {
        const uow = await create();
        await expect(
          uow.run(async ({ offices, activity }) => {
            await offices.save(officeFixture());
            await activity.append(activityFixture());
            throw new Error("échec volontaire");
          }),
        ).rejects.toThrow("échec volontaire");
        expect(await uow.run(({ offices }) => offices.count())).toBe(0);
        expect(await uow.run(({ activity }) => activity.list({ limit: 10 }))).toEqual([]);
      });

      it("deux recrutements concurrents sur la dernière place : un seul réussit", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture({ seats: 3 }));
          await agents.save(agentFixture({ id: "a1" }));
          await agents.save(agentFixture({ id: "a2" }));
        });
        const hire = (id: string) =>
          uow.run(async ({ offices, agents }) => {
            const office = await offices.getForUpdate("office-1");
            const headcount = await agents.countByOffice("office-1");
            // Laisse l'autre transaction s'intercaler si le verrou ne la retient pas.
            for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
            if (!office || headcount >= office.seats) return false;
            await agents.save(agentFixture({ id }));
            return true;
          });
        const outcomes = await Promise.all([hire("a3"), hire("a4")]);
        expect(outcomes.filter(Boolean)).toHaveLength(1);
        expect(await uow.run(({ agents }) => agents.countByOffice("office-1"))).toBe(3);
      });
    });
  });
}
