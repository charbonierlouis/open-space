import { describe, expect, it } from "vitest";
import {
  CeoOfficeExistsError,
  SlotTakenError,
  type OrganisationStore,
  type OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";
import type { ActivityEntry } from "@/features/organisation/domain/activity";
import type { TaskDeliverable } from "@/features/organisation/domain/deliverable";
import type { Agent } from "@/features/organisation/domain/agent";
import type { AgentGroup } from "@/features/organisation/domain/agent-group";
import type { Office } from "@/features/organisation/domain/office";
import type { Task } from "@/features/organisation/domain/task";
import type { ToolRef } from "@/features/organisation/domain/tool";
import type { Workflow } from "@/features/organisation/domain/workflow";
import type { WorkflowRun } from "@/features/organisation/domain/workflow-run";
import {
  activityFixture as baseActivityFixture,
  deliverableFixture as baseDeliverableFixture,
  agentFixture as baseAgentFixture,
  agentGroupFixture as baseAgentGroupFixture,
  officeFixture as baseOfficeFixture,
  taskFixture as baseTaskFixture,
  toolFixture,
  workflowFixture as baseWorkflowFixture,
  workflowRunFixture as baseWorkflowRunFixture,
} from "./organisation-fixtures";

/**
 * Identifiant UUID déterministe, lisible dans le test (`uid("office-1")`) : les identifiants sont
 * des `uuid` en base. Les libellés de même longueur gardent leur ordre (`uid("e1") < uid("e2")`).
 */
export function uid(label: string): string {
  const bytes = [...new TextEncoder().encode(label)];
  if (bytes.length > 15) throw new Error(`Libellé d'identifiant trop long : ${label}`);
  const hex = bytes
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .padEnd(30, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(12, 15)}-8${hex.slice(15, 18)}-${hex.slice(18)}`;
}

const officeFixture = (override: Partial<Office> = {}): Office =>
  baseOfficeFixture({ id: uid("office-1"), ...override });
const agentFixture = (override: Partial<Agent> = {}): Agent =>
  baseAgentFixture({ id: uid("agent-1"), officeId: uid("office-1"), ...override });
const taskFixture = (override: Partial<Task> = {}): Task =>
  baseTaskFixture({
    id: uid("task-1"),
    officeId: uid("office-1"),
    agentId: uid("agent-1"),
    ...override,
  });
const workflowFixture = (override: Partial<Workflow> = {}): Workflow =>
  baseWorkflowFixture({ id: uid("workflow-1"), ...override });
const runFixture = (override: Partial<WorkflowRun> = {}): WorkflowRun =>
  baseWorkflowRunFixture({
    id: uid("run-1"),
    taskId: uid("task-1"),
    ...override,
  });
const activityFixture = (override: Partial<ActivityEntry> = {}): ActivityEntry =>
  baseActivityFixture({ id: uid("entry-1"), ...override });

const deliverableFixture = (override: Partial<TaskDeliverable> = {}): TaskDeliverable =>
  baseDeliverableFixture({
    id: uid("deliv-1"),
    taskId: uid("task-1"),
    agentId: uid("agent-1"),
    officeId: uid("office-1"),
    ...override,
  });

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
    describe("salle de pause (#250)", () => {
      it("enregistre, relit et supprime ; une seule par entreprise", async () => {
        const uow = await create();
        const room = { slot: { x: -3, y: 7 }, createdAt: 4 };
        await uow.run(async ({ breakRooms }) => {
          expect(await breakRooms.get()).toBeNull();
          await breakRooms.save(room);
          expect(await breakRooms.get()).toEqual(room);
        });
        await expect(
          uow.run(({ breakRooms }) => breakRooms.save({ ...room, slot: { x: 1, y: 0 } })),
        ).rejects.toThrow();
        expect(await uow.run(({ breakRooms }) => breakRooms.get())).toEqual(room);
        await uow.run(({ breakRooms }) => breakRooms.delete());
        await uow.run(({ breakRooms }) => breakRooms.delete());
        expect(await uow.run(({ breakRooms }) => breakRooms.get())).toBeNull();
      });
    });

    describe("bureaux", () => {
      it("enregistre, relit, met à jour et supprime", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          expect(await offices.get(uid("office-1"))).toBeNull();
          await offices.save(officeFixture());
          await offices.save(
            officeFixture({
              id: uid("office-2"),
              name: "Annexe",
              createdAt: 2,
              slot: { x: 1, y: 0 },
            }),
          );
          expect(await offices.get(uid("office-1"))).toEqual(officeFixture());
          await offices.save(officeFixture({ seats: 5, updatedAt: 9 }));
          expect(await offices.get(uid("office-1"))).toMatchObject({ seats: 5, updatedAt: 9 });
          expect(await offices.count()).toBe(2);
          await offices.delete(uid("office-2"));
          expect(await offices.count()).toBe(1);
        });
      });

      it("conserve les consignes dans l'ordre, les remplace et les supprime avec le bureau (#445)", async () => {
        const uow = await create();
        const guidelines = [
          { id: uid("g-2"), text: "TDD obligatoire\n« DDD » aussi" },
          { id: uid("g-1"), text: "Seconde" },
        ];
        await uow.run(({ offices }) => offices.save(officeFixture({ guidelines })));
        const read = () => uow.run(({ offices }) => offices.get(uid("office-1")));
        expect((await read())?.guidelines).toEqual(guidelines);
        await uow.run(({ offices }) =>
          offices.save(officeFixture({ guidelines: guidelines.slice(1) })),
        );
        expect((await read())?.guidelines).toEqual(guidelines.slice(1));
        await uow.run(({ offices }) => offices.delete(uid("office-1")));
        await uow.run(({ offices }) => offices.save(officeFixture()));
        expect((await read())?.guidelines).toEqual([]);
      });

      it("conserve le type du bureau (aller-retour) : standard par défaut, ceo", async () => {
        const uow = await create();
        await uow.run(async (tx) => {
          await tx.offices.save(officeFixture());
          await tx.offices.save(
            officeFixture({
              id: uid("office-ceo"),
              kind: "ceo",
              workingDirectory: "",
              seats: 6,
              slot: { x: 1, y: 0 },
            }),
          );
        });
        const offices = await uow.run((tx) => tx.offices.list());
        expect(offices.map((office) => office.kind)).toEqual(["standard", "ceo"]);
      });

      it("refuse un second bureau du CEO dans la même entreprise (filet d'unicité)", async () => {
        const uow = await create();
        const ceo = (n: string, x: number) =>
          officeFixture({ id: uid(n), kind: "ceo", slot: { x, y: 0 }, seats: 6 });
        await uow.run((tx) => tx.offices.save(ceo("ceo-1", 0)));
        await expect(uow.run((tx) => tx.offices.save(ceo("ceo-2", 1)))).rejects.toThrow();
        expect(await uow.run((tx) => tx.offices.count())).toBe(1);
      });

      it("liste dans l'ordre de création", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture({ id: uid("b"), createdAt: 2, slot: { x: 1, y: 0 } }));
          await offices.save(officeFixture({ id: uid("a"), createdAt: 1, slot: { x: 0, y: 0 } }));
          await offices.save(officeFixture({ id: uid("c"), createdAt: 3, slot: { x: 2, y: 0 } }));
          expect((await offices.list()).map((o) => o.id)).toEqual([uid("a"), uid("b"), uid("c")]);
        });
      });

      it("conserve l'accès aux outils (inherit par défaut, explicit avec ses identifiants)", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture());
          expect((await offices.get(uid("office-1")))?.toolAccess).toEqual({ mode: "inherit" });
          const explicit = { mode: "explicit", toolIds: ["docs", "browser"] } as const;
          await offices.save(officeFixture({ toolAccess: explicit }));
          expect((await offices.get(uid("office-1")))?.toolAccess).toEqual(explicit);
          await offices.save(officeFixture({ toolAccess: { mode: "explicit", toolIds: [] } }));
          expect((await offices.list())[0]?.toolAccess).toEqual({ mode: "explicit", toolIds: [] });
        });
      });

      it("lockCreation se résout (verrou de création tenu jusqu'à la fin de la transaction)", async () => {
        const uow = await create();
        await expect(uow.run(({ offices }) => offices.lockCreation())).resolves.toBeUndefined();
      });

      it("conserve l'emplacement et l'ambiance (aller-retour)", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          const office = officeFixture({ slot: { x: -3, y: 7 }, ambiance: "garden" });
          await offices.save(office);
          expect(await offices.get(uid("office-1"))).toEqual(office);
          await offices.save({ ...office, ambiance: "carpet", updatedAt: 5 });
          expect(await offices.get(uid("office-1"))).toMatchObject({
            slot: { x: -3, y: 7 },
            ambiance: "carpet",
          });
        });
      });

      it("refuse deux bureaux sur le même emplacement (SlotTakenError, filet d'unicité)", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture());
        });
        await expect(
          uow.run(async ({ offices }) => {
            await offices.save(officeFixture({ id: uid("office-2") }));
          }),
        ).rejects.toBeInstanceOf(SlotTakenError);
        await uow.run(async ({ offices }) => {
          expect(await offices.count()).toBe(1);
        });
      });

      it("refuse un second bureau du CEO (CeoOfficeExistsError, filet d'unicité), transaction utilisable", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture({ kind: "ceo" }));
          await expect(
            offices.save(officeFixture({ id: uid("office-2"), kind: "ceo", slot: { x: 1, y: 0 } })),
          ).rejects.toBeInstanceOf(CeoOfficeExistsError);
          expect(await offices.count()).toBe(1);
          await offices.save(officeFixture({ id: uid("office-3"), slot: { x: 2, y: 0 } }));
          expect(await offices.count()).toBe(2);
        });
      });

      it("après un SlotTakenError rattrapé, la transaction reste utilisable (savepoint)", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture());
          await expect(offices.save(officeFixture({ id: uid("office-2") }))).rejects.toBeInstanceOf(
            SlotTakenError,
          );
          // Sans savepoint, Postgres répondrait « current transaction is aborted ».
          expect(await offices.count()).toBe(1);
          await offices.save(officeFixture({ id: uid("office-3"), slot: { x: 1, y: 0 } }));
          expect(await offices.count()).toBe(2);
        });
      });

      it("ouvrir, fermer, rouvrir au même emplacement : la cellule libérée est réutilisable", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
          await offices.delete(uid("office-2"));
          await offices.save(officeFixture({ id: uid("office-3"), slot: { x: 1, y: 0 } }));
          expect(await offices.count()).toBe(2);
          expect((await offices.get(uid("office-3")))?.slot).toEqual({ x: 1, y: 0 });
        });
      });

      it("une mise à jour du même bureau garde son emplacement sans conflit", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          await offices.save(officeFixture());
          await expect(offices.save(officeFixture({ name: "Renommé" }))).resolves.toBeUndefined();
        });
      });

      it("getForUpdate renvoie le bureau, ou null s'il n'existe pas", async () => {
        const uow = await create();
        await uow.run(async ({ offices }) => {
          expect(await offices.getForUpdate(uid("office-1"))).toBeNull();
          await offices.save(officeFixture());
          expect(await offices.getForUpdate(uid("office-1"))).toEqual(officeFixture());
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
          expect(await agents.get(uid("agent-1"))).toEqual(agent);
          expect(await agents.getForUpdate(uid("agent-1"))).toEqual(agent);
          expect(await agents.get(uid("absent"))).toBeNull();
          expect(await agents.getForUpdate(uid("absent"))).toBeNull();
        });
      });

      it("conserve les outils à demander (#69) : liste, liste vide et absence sont trois états distincts", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await agents.save(
            agentFixture({
              id: uid("a-list"),
              officeId: uid("office-1"),
              requestableTools: ["Edit", "Bash"],
            }),
          );
          await agents.save(
            agentFixture({ id: uid("a-closed"), officeId: uid("office-1"), requestableTools: [] }),
          );
          await agents.save(agentFixture({ id: uid("a-legacy"), officeId: uid("office-1") }));
          expect((await agents.get(uid("a-list")))?.requestableTools).toEqual(["Edit", "Bash"]);
          expect((await agents.get(uid("a-closed")))?.requestableTools).toEqual([]);
          const legacy = await agents.get(uid("a-legacy"));
          expect(legacy).not.toHaveProperty("requestableTools");
        });
      });

      it("conserve le type de l'agent (aller-retour) : embauché par défaut, ceo", async () => {
        const uow = await create();
        await uow.run(async (tx) => {
          await tx.offices.save(officeFixture());
          await tx.agents.save(agentFixture());
          await tx.agents.save(
            agentFixture({ id: uid("agent-ceo"), kind: "ceo", allowedTools: [] }),
          );
        });
        const agents = await uow.run((tx) => tx.agents.list());
        expect(agents.map((agent) => agent.kind).sort()).toEqual(["ceo", "hired"]);
      });

      it("refuse un second agent CEO dans la même entreprise (filet d'unicité)", async () => {
        const uow = await create();
        await uow.run(async (tx) => {
          await tx.offices.save(officeFixture());
          await tx.agents.save(agentFixture({ id: uid("ceo-1"), kind: "ceo" }));
        });
        await expect(
          uow.run((tx) => tx.agents.save(agentFixture({ id: uid("ceo-2"), kind: "ceo" }))),
        ).rejects.toThrow();
      });

      it("liste et compte par bureau, avec ou sans bureau", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
          await agents.save(
            agentFixture({ id: uid("a1"), officeId: uid("office-1"), createdAt: 1 }),
          );
          await agents.save(
            agentFixture({ id: uid("a2"), officeId: uid("office-2"), createdAt: 2 }),
          );
          await agents.save(agentFixture({ id: uid("a3"), officeId: null, createdAt: 3 }));
          expect((await agents.list()).map((a) => a.id)).toEqual([uid("a1"), uid("a2"), uid("a3")]);
          expect((await agents.list({ officeId: uid("office-1") })).map((a) => a.id)).toEqual([
            uid("a1"),
          ]);
          expect((await agents.list({ officeId: null })).map((a) => a.id)).toEqual([uid("a3")]);
          expect(await agents.countByOffice(uid("office-1"))).toBe(1);
          expect(await agents.countByOffice(uid("office-2"))).toBe(1);
        });
      });

      it("refuse un agent dans un bureau inexistant (clé étrangère)", async () => {
        const uow = await create();
        await expect(
          uow.run(({ agents }) => agents.save(agentFixture({ officeId: uid("absent") }))),
        ).rejects.toThrow();
      });
    });

    describe("accès aux outils d'un agent (#116)", () => {
      it("conserve l'accès (inherit par défaut, explicit avec ses identifiants)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          expect((await agents.get(uid("agent-1")))?.toolAccess).toEqual({ mode: "inherit" });
          const explicit = { mode: "explicit", toolIds: ["docs"] } as const;
          await agents.save(agentFixture({ toolAccess: explicit }));
          expect((await agents.get(uid("agent-1")))?.toolAccess).toEqual(explicit);
          expect((await agents.list())[0]?.toolAccess).toEqual(explicit);
        });
      });
    });

    describe("groupes d'agents (#413)", () => {
      const groupFixture = (override: Partial<AgentGroup> = {}): AgentGroup =>
        baseAgentGroupFixture({
          id: uid("group-1"),
          officeId: uid("office-1"),
          memberIds: [uid("agent-2"), uid("agent-1")],
          ...override,
        });
      const seeded = async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
          await agents.save(agentFixture());
          await agents.save(agentFixture({ id: uid("agent-2") }));
        });
        return uow;
      };
      const save = (uow: OrganisationUnitOfWork, group: AgentGroup) =>
        uow.run(({ agentGroups }) => agentGroups.save(group));
      const list = (uow: OrganisationUnitOfWork, office = "office-1") =>
        uow.run(({ agentGroups }) => agentGroups.listByOffice(uid(office)));

      it("enregistre, relit dans l'ordre des membres, met à jour et supprime", async () => {
        const uow = await seeded();
        await save(uow, groupFixture());
        const other = groupFixture({
          id: uid("group-2"),
          name: "Vide",
          memberIds: [],
          createdAt: 2,
        });
        await save(uow, other);
        await save(uow, groupFixture({ id: uid("group-3"), officeId: uid("office-2") }));
        expect(await list(uow)).toEqual([groupFixture(), other]);

        const revised = groupFixture({ name: "Devs", memberIds: [uid("agent-1")], updatedAt: 9 });
        await save(uow, revised);
        await uow.run(async ({ agentGroups }) => {
          expect(await agentGroups.get(uid("group-1"))).toEqual(revised);
          expect(await agentGroups.get(uid("nope"))).toBeNull();
          await agentGroups.delete(uid("group-1"));
        });
        expect(await list(uow)).toEqual([other]);
      });

      it("list donne les groupes de tous les bureaux, dans l'ordre de création (#415)", async () => {
        const uow = await seeded();
        const far = groupFixture({ id: uid("group-3"), officeId: uid("office-2"), createdAt: 2 });
        await save(uow, far);
        await save(uow, groupFixture());
        expect(await uow.run(({ agentGroups }) => agentGroups.list())).toEqual([
          groupFixture(),
          far,
        ]);
      });

      it("tâches d'un groupe : relues, filtrées, comptées pour le projet, détachées (#415)", async () => {
        const uow = await seeded();
        await save(uow, groupFixture());
        const waiting = taskFixture({ agentId: null, groupId: uid("group-1") });
        const own = taskFixture({ id: uid("task-2"), agentId: null, status: "backlog" });
        await uow.run(async ({ tasks, agentGroups }) => {
          await tasks.save(waiting);
          await tasks.save(own);
          expect(await tasks.get(waiting.id)).toEqual(waiting);
          expect(await tasks.list({ groupId: uid("group-1") })).toEqual([waiting]);
          expect(await tasks.countEngagedByOffice(uid("office-1"))).toBe(1);
          await tasks.detachGroup(uid("group-1"));
          await agentGroups.delete(uid("group-1"));
          expect(await tasks.get(waiting.id)).toEqual({ ...waiting, groupId: null });
        });
      });

      it("supprimer un groupe encore désigné par une tâche est refusé (#415)", async () => {
        const uow = await seeded();
        await save(uow, groupFixture());
        await uow.run(({ tasks }) => tasks.save(taskFixture({ groupId: uid("group-1") })));
        await expect(
          uow.run(({ agentGroups }) => agentGroups.delete(uid("group-1"))),
        ).rejects.toThrow();
      });

      it("removeAgent retire l'agent de tous ses groupes, sans toucher aux autres membres", async () => {
        const uow = await seeded();
        await save(uow, groupFixture());
        await save(
          uow,
          groupFixture({ id: uid("group-2"), name: "B", memberIds: [uid("agent-1")] }),
        );
        await uow.run(({ agentGroups }) => agentGroups.removeAgent(uid("agent-1")));
        expect((await list(uow)).map((group) => group.memberIds)).toEqual([[uid("agent-2")], []]);
      });

      it("supprimer un agent le retire de ses groupes ; supprimer un bureau supprime les siens", async () => {
        const uow = await seeded();
        await save(uow, groupFixture());
        await save(uow, groupFixture({ id: uid("group-2"), officeId: uid("office-2") }));
        await uow.run(async ({ agents, offices }) => {
          await agents.delete(uid("agent-2"));
          await offices.delete(uid("office-2"));
        });
        expect((await list(uow)).map((group) => group.memberIds)).toEqual([[uid("agent-1")]]);
        expect(await list(uow, "office-2")).toEqual([]);
      });

      it("refuse un nom pris dans le bureau (casse ignorée), un bureau ou un membre inexistant", async () => {
        const uow = await seeded();
        await save(uow, groupFixture({ name: "Équipe" }));
        const second = { id: uid("group-2") };
        await expect(save(uow, groupFixture({ ...second, name: "ÉQUIPE" }))).rejects.toThrow();
        await expect(
          save(uow, groupFixture({ ...second, name: "B", officeId: uid("nope") })),
        ).rejects.toThrow();
        await expect(
          save(uow, groupFixture({ ...second, name: "B", memberIds: [uid("nope")] })),
        ).rejects.toThrow();
        expect(await list(uow)).toHaveLength(1);
      });
    });

    describe("outils de l'entreprise (#116)", () => {
      const connector = (id: string, name = id): ToolRef => toolFixture({ id, name });

      it("enregistre, relit, met à jour et supprime", async () => {
        const uow = await create();
        await uow.run(async ({ tools }) => {
          await tools.save(toolFixture());
          expect(await tools.get("docs")).toEqual(toolFixture());
          await tools.save(toolFixture({ name: "Docs renommée" }));
          expect((await tools.get("docs"))?.name).toBe("Docs renommée");
          expect(await tools.list()).toHaveLength(1);
          await tools.delete("docs");
          expect(await tools.get("docs")).toBeNull();
          expect(await tools.list()).toEqual([]);
        });
      });

      it("renvoie null pour un outil inconnu et supprimer un inconnu est sans effet", async () => {
        const uow = await create();
        await uow.run(async ({ tools }) => {
          expect(await tools.get("inconnu")).toBeNull();
          await expect(tools.delete("inconnu")).resolves.toBeUndefined();
        });
      });

      it("liste par identifiant", async () => {
        const uow = await create();
        await uow.run(async ({ tools }) => {
          await tools.save(connector("c"));
          await tools.save(connector("a"));
          await tools.save(connector("b"));
          expect((await tools.list()).map((t) => t.id)).toEqual(["a", "b", "c"]);
        });
      });

      it("aller-retour de chaque type d'outil, sans champ en trop", async () => {
        const uow = await create();
        const second: ToolRef = toolFixture({ id: "live", path: "plugins/live" });
        const plugin: ToolRef = { id: "plug", kind: "plugin", name: "Plugin", path: "plugins/x" };
        const browser: ToolRef = { id: "browser", kind: "browser", name: "Navigateur" };
        await uow.run(async ({ tools }) => {
          for (const tool of [second, plugin, browser]) await tools.save(tool);
          const stored = await tools.list();
          expect(stored).toEqual([browser, second, plugin].sort((x, y) => (x.id < y.id ? -1 : 1)));
          // Aucune clé hors de la liste fermée, aucune valeur nulle déguisée en champ.
          for (const tool of stored) {
            expect(
              Object.values(tool).every((value) => value !== null && value !== undefined),
            ).toBe(true);
          }
        });
      });

      it("lockChanges se résout (verrou tenu jusqu'à la fin de la transaction)", async () => {
        const uow = await create();
        await expect(uow.run(({ tools }) => tools.lockChanges())).resolves.toBeUndefined();
      });

      it("deux transactions sous lockChanges s'exécutent l'une après l'autre", async () => {
        const uow = await create();
        const add = (id: string) =>
          uow.run(async ({ tools }) => {
            await tools.lockChanges();
            const before = await tools.list();
            for (let turn = 0; turn < 60; turn += 1) await tools.list();
            if (before.length > 0) return false;
            await tools.save(connector(id));
            return true;
          });
        const outcomes = await Promise.all([add("a"), add("b")]);
        expect(outcomes.filter(Boolean)).toHaveLength(1);
      });

      it("deux transactions sous lockNames s'exécutent l'une après l'autre (#444)", async () => {
        const uow = await create();
        const add = (id: string) =>
          uow.run(async ({ agents }) => {
            await agents.lockNames();
            const before = await agents.list();
            for (let turn = 0; turn < 60; turn += 1) await agents.list();
            if (before.length > 0) return false;
            await agents.save(agentFixture({ id: uid(id), officeId: null }));
            return true;
          });
        const outcomes = await Promise.all([add("n1"), add("n2")]);
        expect(outcomes.filter(Boolean)).toHaveLength(1);
      });

      it("annulé avec la transaction", async () => {
        const uow = await create();
        await expect(
          uow.run(async ({ tools }) => {
            await tools.save(toolFixture());
            throw new Error("échec volontaire");
          }),
        ).rejects.toThrow("échec volontaire");
        expect(await uow.run(({ tools }) => tools.list())).toEqual([]);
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
            feedback: "Reprends avec des tests.",
            reviewedResult: "premier jet",
            reviewedResultTruncated: true,
          });
          await tasks.save(task);
          expect(await tasks.get(uid("task-1"))).toEqual(task);
          expect(await tasks.getForUpdate(uid("task-1"))).toEqual(task);
          expect(await tasks.get(uid("absent"))).toBeNull();
          expect(await tasks.getForUpdate(uid("absent"))).toBeNull();
          await tasks.save(
            taskFixture({
              id: uid("task-2"),
              status: "backlog",
              failure: null,
              usage: null,
              agentId: null,
            }),
          );
          expect(await tasks.get(uid("task-2"))).toMatchObject({
            status: "backlog",
            failure: null,
            usage: null,
            agentId: null,
            feedback: null,
            reviewedResult: null,
            reviewedResultTruncated: false,
          });
          expect((await tasks.list({ status: "backlog" })).map((t) => t.id)).toEqual([
            uid("task-2"),
          ]);
          // Le retour s'efface avec null (validation).
          await tasks.save({
            ...task,
            feedback: null,
            reviewedResult: null,
            reviewedResultTruncated: false,
          });
          expect(await tasks.get(uid("task-1"))).toMatchObject({
            feedback: null,
            reviewedResult: null,
            reviewedResultTruncated: false,
          });
        });
      });

      it("conserve la question en attente et les échanges ; liste les questions ouvertes (#327, #262)", async () => {
        const uow = await create();
        const pendingQuestion = { text: "Quelle base ?", askedAt: 42, attemptId: uid("att") };
        const task = taskFixture({
          status: "in_progress",
          pendingQuestion,
          exchanges: [{ question: "q", answer: "r", askedAt: 1, answeredAt: 2 }],
        });
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(task);
          await tasks.save(taskFixture({ id: uid("task-2"), status: "in_progress" }));
        });
        // Relue dans une autre transaction : la question survit à un rechargement.
        await uow.run(async ({ tasks }) => {
          expect(await tasks.get(uid("task-1"))).toEqual(task);
          expect(await tasks.listAwaitingAnswer()).toEqual([task]);
          await tasks.save({ ...task, pendingQuestion: null });
          expect(await tasks.listAwaitingAnswer()).toEqual([]);
        });
      });

      it("conserve la décision du CEO (justification, consigne, date), l'efface avec null", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          const ceoDecision = {
            agentId: uid("agent-1"),
            reason: "Elle connaît le front.",
            reformulatedPrompt: "Corrige le bouton.",
            source: "ceo" as const,
            decidedAt: 42,
          };
          const task = taskFixture({ ceoDecision });
          await tasks.save(task);
          expect(await tasks.get(uid("task-1"))).toEqual(task);
          await tasks.save({ ...task, ceoDecision: { ...ceoDecision, reformulatedPrompt: null } });
          expect(await tasks.get(uid("task-1"))).toMatchObject({
            ceoDecision: { reformulatedPrompt: null },
          });
          await tasks.save({ ...task, ceoDecision: null });
          expect(await tasks.get(uid("task-1"))).toMatchObject({ ceoDecision: null });
        });
      });

      it("conserve la tentative (identifiant et date), l'efface avec null", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          const attempt = { id: uid("attempt-1"), claimedAt: 1_234_567 };
          await tasks.save(taskFixture({ attempt }));
          expect(await tasks.get(uid("task-1"))).toMatchObject({ attempt });
          await tasks.save(taskFixture({ attempt: null }));
          expect(await tasks.get(uid("task-1"))).toMatchObject({ attempt: null });
        });
      });

      it("conserve la mise en pause, l'efface avec null (#423)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          const attempt = { id: uid("attempt-1"), claimedAt: 1_234_567 };
          const paused = { status: "in_progress", attempt, pausedAt: 2_345_678 } as const;
          await tasks.save(taskFixture(paused));
          expect(await tasks.get(uid("task-1"))).toMatchObject(paused);
          await tasks.save(taskFixture({ ...paused, pausedAt: null }));
          expect(await tasks.get(uid("task-1"))).toMatchObject({ pausedAt: null });
        });
      });

      it("lockDispatch se résout (verrou de répartition tenu jusqu'à la fin de la transaction)", async () => {
        const uow = await create();
        await expect(uow.run(({ tasks }) => tasks.lockDispatch())).resolves.toBeUndefined();
      });

      it("deux transactions sous lockDispatch s'exécutent l'une après l'autre", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(taskFixture());
        });
        const claim = (attempt: string) =>
          uow.run(async ({ tasks }) => {
            await tasks.lockDispatch();
            const [task] = await tasks.list({ status: "todo" });
            // Lectures répétées : laissent l'autre transaction s'intercaler si le verrou ne la retient pas.
            for (let turn = 0; turn < 60; turn += 1) await tasks.list({ status: "todo" });
            if (!task || task.attempt) return false;
            await tasks.save({ ...task, attempt: { id: attempt, claimedAt: 1 } });
            return true;
          });
        const outcomes = await Promise.all([claim(uid("att-a")), claim(uid("att-b"))]);
        expect(outcomes.filter(Boolean)).toHaveLength(1);
      });

      it("filtre par bureau, agent et statut ; compte les tâches ouvertes", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
          await agents.save(agentFixture({ id: uid("a1") }));
          await agents.save(agentFixture({ id: uid("a2"), officeId: uid("office-2") }));
          await tasks.save(
            taskFixture({ id: uid("t1"), agentId: uid("a1"), status: "todo", createdAt: 1 }),
          );
          await tasks.save(
            taskFixture({ id: uid("t2"), agentId: uid("a1"), status: "in_progress", createdAt: 2 }),
          );
          await tasks.save(
            taskFixture({ id: uid("t3"), agentId: uid("a1"), status: "review", createdAt: 3 }),
          );
          await tasks.save(
            taskFixture({ id: uid("t4"), agentId: uid("a1"), status: "done", createdAt: 4 }),
          );
          await tasks.save(
            taskFixture({
              id: uid("t5"),
              officeId: uid("office-2"),
              agentId: uid("a2"),
              createdAt: 5,
            }),
          );
          const ids = async (filter?: Parameters<typeof tasks.list>[0]) =>
            (await tasks.list(filter)).map((t) => t.id);
          expect(await ids()).toEqual([uid("t1"), uid("t2"), uid("t3"), uid("t4"), uid("t5")]);
          expect(await ids({ officeId: uid("office-2") })).toEqual([uid("t5")]);
          expect(await ids({ agentId: uid("a1") })).toEqual([
            uid("t1"),
            uid("t2"),
            uid("t3"),
            uid("t4"),
          ]);
          expect(await ids({ status: "review" })).toEqual([uid("t3")]);
          expect(await ids({ officeId: uid("office-1"), status: "todo" })).toEqual([uid("t1")]);
          expect(await ids({ limit: 2 })).toEqual([uid("t1"), uid("t2")]);
          expect(await ids({ limit: 2, offset: 2 })).toEqual([uid("t3"), uid("t4")]);
          expect(await ids({ offset: 4 })).toEqual([uid("t5")]);
          expect(await ids({ officeId: uid("office-1"), limit: 1, offset: 1 })).toEqual([
            uid("t2"),
          ]);
          expect(await tasks.countOpenByAgent(uid("a1"))).toBe(2);
          expect(await tasks.countByOffice(uid("office-1"))).toBe(4);
          await tasks.delete(uid("t1"));
          expect(await tasks.countByOffice(uid("office-1"))).toBe(3);
        });
      });

      it("exclut à la demande les tâches terminées avant un instant, sans les supprimer (#449)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          const put = (id: string, createdAt: number, changes: Partial<Task>) =>
            tasks.save(taskFixture({ id: uid(id), createdAt, ...changes }));
          await put("avant", 1, { status: "done", completedAt: 999, updatedAt: 5_000 });
          await put("borne", 2, { status: "done", completedAt: 1_000 });
          await put("relue", 3, { status: "review", completedAt: 1 });
          const ids = async (filter?: Parameters<typeof tasks.list>[0]) =>
            (await tasks.list(filter)).map((t) => t.id);
          expect(await ids({ completedSince: 1_000 })).toEqual([uid("borne"), uid("relue")]);
          expect(await ids({ completedSince: 1_000, limit: 1 })).toEqual([uid("borne")]);
          expect(await ids()).toEqual([uid("avant"), uid("borne"), uid("relue")]);
          expect(await tasks.get(uid("avant"))).toMatchObject({ completedAt: 999 });
        });
      });

      it("déplace les tâches d'un bureau et leurs livrables, sans leur groupe (#449)", async () => {
        const uow = await create();
        const group = baseAgentGroupFixture({
          id: uid("group-1"),
          officeId: uid("office-1"),
          memberIds: [uid("agent-1")],
        });
        const moved = taskFixture({ status: "done", completedAt: 2, groupId: group.id });
        await uow.run(async ({ offices, agents, agentGroups, tasks, deliverables }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
          await agents.save(agentFixture());
          await agentGroups.save(group);
          await tasks.save(moved);
          await deliverables.saveAll([deliverableFixture()]);
          await tasks.moveToOffice(uid("office-1"), uid("office-2"));
          await deliverables.moveToOffice(uid("office-1"), uid("office-2"));
          expect(await tasks.get(moved.id)).toEqual({
            ...moved,
            officeId: uid("office-2"),
            groupId: null,
          });
          expect(await deliverables.list({ officeId: uid("office-2"), limit: 10 })).toEqual([
            deliverableFixture({ officeId: uid("office-2") }),
          ]);
        });
      });

      it("compte les tâches engagées d'un bureau : in_progress, ou todo avec un agent", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } }));
          await agents.save(agentFixture({ id: uid("a1") }));
          await agents.save(agentFixture({ id: uid("a2"), officeId: uid("office-2") }));
          const put = (id: string, status: Task["status"], agentId: string | null) =>
            tasks.save(taskFixture({ id: uid(id), status, agentId: agentId && uid(agentId) }));
          expect(await tasks.countEngagedByOffice(uid("office-1"))).toBe(0);
          await put("t1", "todo", null);
          await put("t2", "review", "a1");
          await put("t3", "done", "a1");
          expect(await tasks.countEngagedByOffice(uid("office-1"))).toBe(0);
          await put("t4", "todo", "a1");
          await put("t5", "in_progress", "a1");
          await put("t6", "in_progress", null);
          await tasks.save(
            taskFixture({ id: uid("t7"), officeId: uid("office-2"), agentId: uid("a2") }),
          );
          expect(await tasks.countEngagedByOffice(uid("office-1"))).toBe(3);
          expect(await tasks.countEngagedByOffice(uid("office-2"))).toBe(1);
        });
      });

      describe("tâches créées par un agent (#212)", () => {
        const byAgent = (requestId: string, sourceTaskId = uid("source")) => ({
          agentId: uid("agent-1"),
          sourceTaskId,
          depth: 1,
          requestId,
        });

        it("enregistre et relit la trace de l'agent, nulle par défaut", async () => {
          const uow = await create();
          await uow.run(async ({ offices, agents, tasks }) => {
            await offices.save(officeFixture());
            await agents.save(agentFixture());
            const task = taskFixture({ id: uid("t1"), createdByAgent: byAgent("req-1") });
            await tasks.save(task);
            await tasks.save(taskFixture({ id: uid("t2") }));
            expect(await tasks.get(uid("t1"))).toEqual(task);
            expect(await tasks.get(uid("t2"))).toMatchObject({ createdByAgent: null });
          });
        });

        it("retrouve la tâche d'une demande par son requestId", async () => {
          const uow = await create();
          await uow.run(async ({ offices, agents, tasks }) => {
            await offices.save(officeFixture());
            await agents.save(agentFixture());
            await tasks.save(taskFixture({ id: uid("t1"), createdByAgent: byAgent("req-1") }));
            await tasks.save(taskFixture({ id: uid("t2") }));
            expect((await tasks.findByAgentRequest("req-1"))?.id).toBe(uid("t1"));
            expect(await tasks.findByAgentRequest("absent")).toBeNull();
          });
        });

        it("compte les tâches créées depuis une tâche source", async () => {
          const uow = await create();
          await uow.run(async ({ offices, agents, tasks }) => {
            await offices.save(officeFixture());
            await agents.save(agentFixture());
            await tasks.save(taskFixture({ id: uid("t1"), createdByAgent: byAgent("r1") }));
            await tasks.save(taskFixture({ id: uid("t2"), createdByAgent: byAgent("r2") }));
            await tasks.save(
              taskFixture({ id: uid("t3"), createdByAgent: byAgent("r3", uid("autre")) }),
            );
            await tasks.save(taskFixture({ id: uid("t4") }));
            expect(await tasks.countCreatedFromSource(uid("source"))).toBe(2);
            expect(await tasks.countCreatedFromSource(uid("autre"))).toBe(1);
            expect(await tasks.countCreatedFromSource(uid("rien"))).toBe(0);
          });
        });

        it("refuse deux tâches pour un même requestId (unicité)", async () => {
          const uow = await create();
          await expect(
            uow.run(async ({ offices, agents, tasks }) => {
              await offices.save(officeFixture());
              await agents.save(agentFixture());
              await tasks.save(taskFixture({ id: uid("t1"), createdByAgent: byAgent("req-1") }));
              await tasks.save(taskFixture({ id: uid("t2"), createdByAgent: byAgent("req-1") }));
            }),
          ).rejects.toThrow();
        });
      });

      it("refuse une tâche dans un bureau inexistant (clé étrangère)", async () => {
        const uow = await create();
        await expect(
          uow.run(({ tasks }) =>
            tasks.save(taskFixture({ officeId: uid("absent"), agentId: null })),
          ),
        ).rejects.toThrow();
      });
    });

    describe("workflows (#71)", () => {
      it("enregistre et relit un workflow (étapes, suites et limite de tours compris)", async () => {
        const uow = await create();
        await uow.run((tx) => tx.workflows.save(workflowFixture()));
        const stored = await uow.run((tx) => tx.workflows.get(uid("workflow-1")));
        expect(stored).toEqual(workflowFixture());
        expect(await uow.run((tx) => tx.workflows.getForUpdate(uid("workflow-1")))).toEqual(
          workflowFixture(),
        );
      });

      it("renvoie null pour un workflow inconnu", async () => {
        const uow = await create();
        expect(await uow.run((tx) => tx.workflows.get(uid("workflow-x")))).toBeNull();
        expect(await uow.run((tx) => tx.workflows.getForUpdate(uid("workflow-x")))).toBeNull();
      });

      it("met à jour un workflow existant (même identifiant)", async () => {
        const uow = await create();
        await uow.run((tx) => tx.workflows.save(workflowFixture()));
        await uow.run((tx) =>
          tx.workflows.save(workflowFixture({ name: "Renommé", maxLoops: 7, updatedAt: 9 })),
        );
        const listed = await uow.run((tx) => tx.workflows.list());
        expect(listed).toHaveLength(1);
        expect(listed[0]).toMatchObject({ name: "Renommé", maxLoops: 7, updatedAt: 9 });
      });

      it("liste dans l'ordre de création, puis supprime", async () => {
        const uow = await create();
        await uow.run(async (tx) => {
          await tx.workflows.save(workflowFixture({ id: uid("workflow-b"), createdAt: 2 }));
          await tx.workflows.save(workflowFixture({ id: uid("workflow-a"), createdAt: 1 }));
        });
        expect((await uow.run((tx) => tx.workflows.list())).map((w) => w.id)).toEqual([
          uid("workflow-a"),
          uid("workflow-b"),
        ]);
        await uow.run((tx) => tx.workflows.delete(uid("workflow-a")));
        expect((await uow.run((tx) => tx.workflows.list())).map((w) => w.id)).toEqual([
          uid("workflow-b"),
        ]);
      });

      describe("workflows créés par un agent (#213)", () => {
        const byAgent = (requestId: string, sourceTaskId = uid("source")) => ({
          agentId: uid("agent-1"),
          sourceTaskId,
          requestId,
        });

        it("enregistre et relit la trace de l'agent, nulle par défaut", async () => {
          const uow = await create();
          await uow.run(async ({ workflows }) => {
            const created = workflowFixture({
              id: uid("wf-1"),
              createdByAgent: byAgent("req-1"),
            });
            await workflows.save(created);
            await workflows.save(workflowFixture({ id: uid("wf-2") }));
            expect(await workflows.get(uid("wf-1"))).toEqual(created);
            expect(await workflows.get(uid("wf-2"))).toMatchObject({ createdByAgent: null });
          });
        });

        it("retrouve le workflow d'une demande par son requestId", async () => {
          const uow = await create();
          await uow.run(async ({ workflows }) => {
            await workflows.save(
              workflowFixture({ id: uid("wf-1"), createdByAgent: byAgent("req-1") }),
            );
            await workflows.save(workflowFixture({ id: uid("wf-2") }));
            expect((await workflows.findByAgentRequest("req-1"))?.id).toBe(uid("wf-1"));
            expect(await workflows.findByAgentRequest("absent")).toBeNull();
          });
        });

        it("compte les workflows créés depuis une tâche source", async () => {
          const uow = await create();
          await uow.run(async ({ workflows }) => {
            await workflows.save(
              workflowFixture({ id: uid("wf-1"), createdByAgent: byAgent("r1") }),
            );
            await workflows.save(
              workflowFixture({ id: uid("wf-2"), createdByAgent: byAgent("r2") }),
            );
            await workflows.save(
              workflowFixture({ id: uid("wf-3"), createdByAgent: byAgent("r3", uid("autre")) }),
            );
            await workflows.save(workflowFixture({ id: uid("wf-4") }));
            expect(await workflows.countCreatedFromSource(uid("source"))).toBe(2);
            expect(await workflows.countCreatedFromSource(uid("autre"))).toBe(1);
            expect(await workflows.countCreatedFromSource(uid("rien"))).toBe(0);
          });
        });

        it("refuse deux workflows pour un même requestId (unicité)", async () => {
          const uow = await create();
          await expect(
            uow.run(async ({ workflows }) => {
              await workflows.save(
                workflowFixture({ id: uid("wf-1"), createdByAgent: byAgent("req-1") }),
              );
              await workflows.save(
                workflowFixture({ id: uid("wf-2"), createdByAgent: byAgent("req-1") }),
              );
            }),
          ).rejects.toThrow();
        });
      });
    });

    describe("exécutions de workflow (#73)", () => {
      const seed = async (uow: OrganisationUnitOfWork) =>
        uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(taskFixture());
        });
      const finished = {
        stepId: "write",
        agentId: uid("agent-1"),
        attemptId: uid("attempt-1"),
        startedAt: 2,
        finishedAt: 3,
        issue: "ko" as const,
        result: "Compte rendu",
        resultTruncated: true,
        verdict: { outcome: "ko" as const, comment: "À revoir", missing: false },
        failure: null,
        launchedAt: 2,
      };

      it("enregistre et relit une exécution (étapes, affectation, historique, dernier travail)", async () => {
        const uow = await create();
        await seed(uow);
        const run = runFixture({
          status: "paused",
          pauseMessage: "Interrompue",
          currentAttemptId: null,
          pendingKoComment: "À revoir",
          lastWork: { result: "Code", truncated: false },
          history: [finished],
          loops: 2,
          stopReason: null,
        });
        await uow.run((tx) => tx.workflowRuns.save(run));
        expect(await uow.run((tx) => tx.workflowRuns.get(uid("run-1")))).toEqual(run);
        expect(await uow.run((tx) => tx.workflowRuns.get(uid("run-x")))).toBeNull();
      });

      it("met à jour une exécution existante (même identifiant)", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run((tx) => tx.workflowRuns.save(runFixture()));
        const next = runFixture({
          status: "stopped",
          stopReason: "too_many_loops",
          loops: 4,
          updatedAt: 9,
        });
        await uow.run((tx) => tx.workflowRuns.save(next));
        expect(await uow.run((tx) => tx.workflowRuns.get(uid("run-1")))).toEqual(next);
      });

      it("retrouve l'exécution active d'une tâche (en cours ou en pause), pas une terminée", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(async (tx) => {
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-old"), status: "completed", createdAt: 1 }),
          );
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-new"), status: "paused", createdAt: 2 }),
          );
        });
        const active = await uow.run((tx) => tx.workflowRuns.getActiveByTask(uid("task-1")));
        expect(active?.id).toBe(uid("run-new"));
        await uow.run((tx) =>
          tx.workflowRuns.save(
            runFixture({ id: uid("run-new"), status: "completed", createdAt: 2 }),
          ),
        );
        expect(await uow.run((tx) => tx.workflowRuns.getActiveByTask(uid("task-1")))).toBeNull();
      });

      it("renvoie la dernière exécution d'une tâche, terminée ou non", async () => {
        const uow = await create();
        await seed(uow);
        expect(await uow.run((tx) => tx.workflowRuns.latestByTask(uid("task-1")))).toBeNull();
        await uow.run(async (tx) => {
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-a"), status: "stopped", createdAt: 1 }),
          );
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-b"), status: "completed", createdAt: 2 }),
          );
        });
        expect((await uow.run((tx) => tx.workflowRuns.latestByTask(uid("task-1"))))?.id).toBe(
          uid("run-b"),
        );
      });

      it("lit la dernière exécution de plusieurs tâches d'un coup, une par tâche (#312)", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(async (tx) => {
          await tx.tasks.save(taskFixture({ id: uid("task-2") }));
          await tx.tasks.save(taskFixture({ id: uid("task-3") }));
          const save = (
            id: string,
            task: string,
            status: "stopped" | "paused",
            createdAt: number,
          ) =>
            tx.workflowRuns.save(runFixture({ id: uid(id), taskId: uid(task), status, createdAt }));
          await save("run-a", "task-1", "stopped", 1);
          await save("run-b", "task-1", "paused", 2);
          await save("run-c", "task-2", "stopped", 3);
        });
        const read = (ids: string[]) =>
          uow.run((tx) => tx.workflowRuns.listLatestByTasks(ids.map((id) => uid(id))));
        const latest = await read(["task-1", "task-2", "task-3"]);
        expect(latest.map((run) => run.id).sort()).toEqual([uid("run-b"), uid("run-c")].sort());
        expect((await read(["task-2"])).map((run) => run.id)).toEqual([uid("run-c")]);
        expect(await read([])).toEqual([]);
      });

      it("liste les exécutions actives de l'entreprise", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(taskFixture());
          await tasks.save(taskFixture({ id: uid("task-2") }));
          await tasks.save(taskFixture({ id: uid("task-3") }));
        });
        await uow.run(async (tx) => {
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-1"), taskId: uid("task-1"), status: "running" }),
          );
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-2"), taskId: uid("task-2"), status: "paused" }),
          );
          await tx.workflowRuns.save(
            runFixture({ id: uid("run-3"), taskId: uid("task-3"), status: "completed" }),
          );
        });
        const active = await uow.run((tx) => tx.workflowRuns.listActive());
        expect(active.map((r) => r.id).sort()).toEqual([uid("run-1"), uid("run-2")]);
      });

      it("refuse une seconde exécution active pour la même tâche (index unique partiel)", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run((tx) => tx.workflowRuns.save(runFixture()));
        await expect(
          uow.run((tx) => tx.workflowRuns.save(runFixture({ id: uid("run-2"), status: "paused" }))),
        ).rejects.toThrow();
        // Une exécution terminée ne bloque pas la suivante.
        await uow.run((tx) => tx.workflowRuns.save(runFixture({ status: "completed" })));
        await expect(
          uow.run((tx) => tx.workflowRuns.save(runFixture({ id: uid("run-2") }))),
        ).resolves.toBeUndefined();
      });

      it("refuse une exécution sur une tâche inexistante (clé étrangère)", async () => {
        const uow = await create();
        await expect(uow.run((tx) => tx.workflowRuns.save(runFixture()))).rejects.toThrow();
      });

      it("supprimer la tâche supprime ses exécutions", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run((tx) => tx.workflowRuns.save(runFixture({ status: "completed" })));
        await uow.run((tx) => tx.tasks.delete(uid("task-1")));
        expect(await uow.run((tx) => tx.workflowRuns.get(uid("run-1")))).toBeNull();
      });

      describe("exécutions lancées par un agent (#213)", () => {
        const startedBy = (requestId: string, sourceTaskId = uid("source")) => ({
          agentId: uid("agent-1"),
          sourceTaskId,
          requestId,
        });
        const seedTasks = async (uow: OrganisationUnitOfWork) =>
          uow.run(async ({ offices, agents, tasks }) => {
            await offices.save(officeFixture());
            await agents.save(agentFixture());
            for (const n of [1, 2, 3, 4]) {
              await tasks.save(taskFixture({ id: uid(`task-${n}`) }));
            }
          });

        it("enregistre et relit la trace de l'agent, nulle par défaut", async () => {
          const uow = await create();
          await seedTasks(uow);
          const run = runFixture({ id: uid("run-a"), startedByAgent: startedBy("req-1") });
          await uow.run(async ({ workflowRuns }) => {
            await workflowRuns.save(run);
            await workflowRuns.save(
              runFixture({ id: uid("run-b"), taskId: uid("task-2"), status: "completed" }),
            );
            expect(await workflowRuns.get(uid("run-a"))).toEqual(run);
            expect(await workflowRuns.get(uid("run-b"))).toMatchObject({ startedByAgent: null });
          });
        });

        it("retrouve l'exécution d'une demande par son requestId", async () => {
          const uow = await create();
          await seedTasks(uow);
          await uow.run(async ({ workflowRuns }) => {
            await workflowRuns.save(
              runFixture({ id: uid("run-a"), startedByAgent: startedBy("req-1") }),
            );
            expect((await workflowRuns.findByAgentRequest("req-1"))?.id).toBe(uid("run-a"));
            expect(await workflowRuns.findByAgentRequest("absent")).toBeNull();
          });
        });

        it("compte les exécutions lancées depuis une tâche source, terminées comprises", async () => {
          const uow = await create();
          await seedTasks(uow);
          await uow.run(async ({ workflowRuns }) => {
            await workflowRuns.save(
              runFixture({
                id: uid("run-1"),
                taskId: uid("task-1"),
                status: "completed",
                startedByAgent: startedBy("r1"),
              }),
            );
            await workflowRuns.save(
              runFixture({
                id: uid("run-2"),
                taskId: uid("task-2"),
                startedByAgent: startedBy("r2"),
              }),
            );
            await workflowRuns.save(
              runFixture({
                id: uid("run-3"),
                taskId: uid("task-3"),
                startedByAgent: startedBy("r3", uid("autre")),
              }),
            );
            await workflowRuns.save(runFixture({ id: uid("run-4"), taskId: uid("task-4") }));
            expect(await workflowRuns.countStartedFromSource(uid("source"))).toBe(2);
            expect(await workflowRuns.countStartedFromSource(uid("autre"))).toBe(1);
            expect(await workflowRuns.countStartedFromSource(uid("rien"))).toBe(0);
          });
        });

        it("refuse deux exécutions pour un même requestId (unicité)", async () => {
          const uow = await create();
          await seedTasks(uow);
          await expect(
            uow.run(async ({ workflowRuns }) => {
              await workflowRuns.save(
                runFixture({
                  id: uid("run-1"),
                  taskId: uid("task-1"),
                  status: "completed",
                  startedByAgent: startedBy("req-1"),
                }),
              );
              await workflowRuns.save(
                runFixture({
                  id: uid("run-2"),
                  taskId: uid("task-2"),
                  startedByAgent: startedBy("req-1"),
                }),
              );
            }),
          ).rejects.toThrow();
        });
      });
    });

    describe("suppressions et clés étrangères", () => {
      it("supprimer un agent met à null l'agentId de ses tâches (elles survivent)", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(taskFixture({ status: "done" }));
          await agents.delete(uid("agent-1"));
          expect(await agents.get(uid("agent-1"))).toBeNull();
          expect(await tasks.get(uid("task-1"))).toMatchObject({ status: "done", agentId: null });
        });
      });

      it("refuse de supprimer un bureau qui a encore des agents", async () => {
        const uow = await create();
        await uow.run(async ({ offices, agents }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
        });
        await expect(uow.run(({ offices }) => offices.delete(uid("office-1")))).rejects.toThrow();
      });

      it("refuse de supprimer un bureau qui a encore des tâches", async () => {
        const uow = await create();
        await uow.run(async ({ offices, tasks }) => {
          await offices.save(officeFixture());
          await tasks.save(taskFixture({ agentId: null }));
        });
        await expect(uow.run(({ offices }) => offices.delete(uid("office-1")))).rejects.toThrow();
      });
    });

    describe("livrables (#124)", () => {
      const seed = (uow: OrganisationUnitOfWork) =>
        uow.run(async ({ offices, agents, tasks }) => {
          await offices.save(officeFixture());
          await agents.save(agentFixture());
          await tasks.save(taskFixture());
        });

      it("enregistre et relit, du plus récent au plus ancien", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(({ deliverables }) =>
          deliverables.saveAll([
            deliverableFixture({ id: uid("d1"), path: "a.md", createdAt: 10 }),
            deliverableFixture({ id: uid("d2"), path: "b.html", kind: "html", createdAt: 20 }),
          ]),
        );
        const listed = await uow.run(({ deliverables }) => deliverables.list({ limit: 10 }));
        expect(listed).toEqual([
          deliverableFixture({ id: uid("d2"), path: "b.html", kind: "html", createdAt: 20 }),
          deliverableFixture({ id: uid("d1"), path: "a.md", createdAt: 10 }),
        ]);
      });

      it("unique par (tâche, chemin) : un nouvel enregistrement met à jour sans changer l'identifiant", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(({ deliverables }) =>
          deliverables.saveAll([deliverableFixture({ id: uid("d1"), title: "V1" })]),
        );
        await uow.run(({ deliverables }) =>
          deliverables.saveAll([
            deliverableFixture({ id: uid("d2"), title: "V2", bytes: 9, origin: "declared" }),
          ]),
        );
        const listed = await uow.run(({ deliverables }) => deliverables.list({ limit: 10 }));
        expect(listed).toEqual([
          deliverableFixture({ id: uid("d1"), title: "V2", bytes: 9, origin: "declared" }),
        ]);
      });

      it("une nouvelle tentative met aussi à jour agent, bureau, dossier de travail et date", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(({ offices }) =>
          offices.save(officeFixture({ id: uid("office-2"), slot: { x: 1, y: 0 } })),
        );
        await uow.run(({ deliverables }) =>
          deliverables.saveAll([deliverableFixture({ id: uid("d1"), createdAt: 10 })]),
        );
        const retry = deliverableFixture({
          id: uid("d2"),
          officeId: uid("office-2"),
          agentId: null,
          workingDirectory: "autre-projet",
          createdAt: 50,
        });
        await uow.run(({ deliverables }) => deliverables.saveAll([retry]));
        const listed = await uow.run(({ deliverables }) => deliverables.list({ limit: 10 }));
        expect(listed).toEqual([{ ...retry, id: uid("d1") }]);
      });

      it("filtre par bureau, agent, tâche, type et texte (jokers neutralisés), puis pagine", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(({ deliverables }) =>
          deliverables.saveAll([
            deliverableFixture({ id: uid("d1"), path: "a.md", title: "Plan 100%", createdAt: 1 }),
            deliverableFixture({
              id: uid("d2"),
              path: "b.csv",
              kind: "csv",
              title: "Chiffres",
              createdAt: 2,
            }),
            deliverableFixture({ id: uid("d3"), path: "c_d.md", title: "Autre", createdAt: 3 }),
          ]),
        );
        const ids = (query: Record<string, unknown>) =>
          uow.run(async ({ deliverables }) =>
            (await deliverables.list({ limit: 10, ...query })).map((d) => d.id),
          );
        expect(await ids({ kind: "csv" })).toEqual([uid("d2")]);
        expect(await ids({ officeId: uid("office-1") })).toHaveLength(3);
        expect(await ids({ officeId: uid("autre") })).toEqual([]);
        expect(await ids({ agentId: uid("agent-1"), taskId: uid("task-1") })).toHaveLength(3);
        expect(await ids({ taskId: uid("autre") })).toEqual([]);
        expect(await ids({ text: "PLAN" })).toEqual([uid("d1")]);
        expect(await ids({ text: "%" })).toEqual([uid("d1")]);
        expect(await ids({ text: "_" })).toEqual([uid("d3")]);
        expect(await ids({ limit: 2 })).toEqual([uid("d3"), uid("d2")]);
        expect(await ids({ limit: 2, offset: 2 })).toEqual([uid("d1")]);
      });

      it("suit la tâche : supprimer la tâche supprime ses livrables", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(({ deliverables }) => deliverables.saveAll([deliverableFixture()]));
        await uow.run(({ tasks }) => tasks.delete(uid("task-1")));
        expect(await uow.run(({ deliverables }) => deliverables.list({ limit: 10 }))).toEqual([]);
      });

      it("congédier l'agent garde le livrable, sans agent", async () => {
        const uow = await create();
        await seed(uow);
        await uow.run(({ deliverables }) => deliverables.saveAll([deliverableFixture()]));
        await uow.run(({ agents }) => agents.delete(uid("agent-1")));
        const listed = await uow.run(({ deliverables }) => deliverables.list({ limit: 10 }));
        expect(listed).toEqual([deliverableFixture({ agentId: null })]);
      });

      it("refuse un livrable dont la tâche n'existe pas", async () => {
        const uow = await create();
        await seed(uow);
        await expect(
          uow.run(({ deliverables }) =>
            deliverables.saveAll([deliverableFixture({ taskId: uid("fantome") })]),
          ),
        ).rejects.toThrow();
      });
    });

    describe("journal d'activité", () => {
      const seed = async (uow: OrganisationUnitOfWork) =>
        uow.run(async ({ activity }) => {
          await activity.append(activityFixture({ id: uid("e1"), at: 10, officeId: uid("o1") }));
          await activity.append(
            activityFixture({ id: uid("e2"), at: 20, officeId: uid("o1"), agentId: uid("a1") }),
          );
          await activity.append(
            activityFixture({ id: uid("e3"), at: 20, officeId: uid("o2"), taskId: uid("t1") }),
          );
          await activity.append(activityFixture({ id: uid("e4"), at: 30, officeId: null }));
        });

      it("liste de l'entrée la plus récente à la plus ancienne (at, puis id)", async () => {
        const uow = await create();
        await seed(uow);
        const entries = await uow.run(({ activity }) => activity.list({ limit: 10 }));
        expect(entries.map((e) => e.id)).toEqual([uid("e4"), uid("e3"), uid("e2"), uid("e1")]);
        expect(entries[0]).toEqual(activityFixture({ id: uid("e4"), at: 30 }));
      });

      it("filtre par bureau, agent et tâche", async () => {
        const uow = await create();
        await seed(uow);
        const ids = async (query: { officeId?: string; agentId?: string; taskId?: string }) =>
          (await uow.run(({ activity }) => activity.list({ ...query, limit: 10 }))).map(
            (e) => e.id,
          );
        expect(await ids({ officeId: uid("o1") })).toEqual([uid("e2"), uid("e1")]);
        expect(await ids({ agentId: uid("a1") })).toEqual([uid("e2")]);
        expect(await ids({ taskId: uid("t1") })).toEqual([uid("e3")]);
      });

      it("pagine avec before (strictement plus anciennes) et limit", async () => {
        const uow = await create();
        await seed(uow);
        const page = (query: { before?: string; limit: number }) =>
          uow.run(async ({ activity }) => (await activity.list(query)).map((e) => e.id));
        expect(await page({ limit: 2 })).toEqual([uid("e4"), uid("e3")]);
        expect(await page({ before: uid("e3"), limit: 2 })).toEqual([uid("e2"), uid("e1")]);
        expect(await page({ before: uid("e1"), limit: 2 })).toEqual([]);
      });

      it("renvoie une liste vide si l'identifiant before est inconnu", async () => {
        const uow = await create();
        await seed(uow);
        expect(
          await uow.run(({ activity }) => activity.list({ before: uid("absent"), limit: 5 })),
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
        expect(await uow.run(({ offices }) => offices.get(uid("office-1")))).not.toBeNull();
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
          await agents.save(agentFixture({ id: uid("a1") }));
          await agents.save(agentFixture({ id: uid("a2") }));
        });
        const hire = (id: string) =>
          uow.run(async ({ offices, agents }) => {
            const office = await offices.getForUpdate(uid("office-1"));
            const headcount = await agents.countByOffice(uid("office-1"));
            // Laisse l'autre transaction s'intercaler si le verrou ne la retient pas : des lectures
            // répétées (allers-retours réels vers la base, sans minuterie) retardent l'écriture.
            for (let turn = 0; turn < 60; turn += 1) await agents.countByOffice(uid("office-1"));
            if (!office || headcount >= office.seats) return false;
            await agents.save(agentFixture({ id }));
            return true;
          });
        const outcomes = await Promise.all([hire(uid("a3")), hire(uid("a4"))]);
        expect(outcomes.filter(Boolean)).toHaveLength(1);
        expect(await uow.run(({ agents }) => agents.countByOffice(uid("office-1")))).toBe(3);
      });
    });
  });
}

/** Deux entreprises existantes dans un stockage vide (les adapters SQL les insèrent d'abord). */
export interface TwoCompanies {
  readonly store: OrganisationStore;
  readonly companyA: string;
  readonly companyB: string;
}

/**
 * Suite d'isolation des dépôts (#76) : tout ce qui appartient à l'entreprise A est invisible et
 * intouchable pour l'entreprise B, même avec les identifiants de A. Jouée contre le faux en
 * mémoire, Drizzle/PGlite et Postgres réel.
 */
export function describeCompanyIsolationContract(
  name: string,
  create: () => TwoCompanies | Promise<TwoCompanies>,
): void {
  describe(`isolation des entreprises : ${name}`, () => {
    /** A possède un jeu complet de données ; renvoie les unités de travail de A et de B. */
    async function populated() {
      const { store, companyA, companyB } = await create();
      const a = store.forCompany(companyA);
      const b = store.forCompany(companyB);
      await a.run(async (tx) => {
        await tx.offices.save(officeFixture());
        await tx.agents.save(agentFixture());
        await tx.tasks.save(taskFixture());
        await tx.customProfiles.save({
          id: uid("profile-1"),
          name: "Léa",
          jobTitle: "Relectrice",
          instructions: "Tu relis.",
          capabilities: ["read"],
          model: "haiku",
          color: "#3b82f6",
          createdAt: 1,
        });
        await tx.workflows.save(workflowFixture());
        await tx.workflowRuns.save(runFixture());
        await tx.activity.append(
          activityFixture({ officeId: uid("office-1"), taskId: uid("task-1") }),
        );
        await tx.deliverables.saveAll([deliverableFixture()]);
      });
      return { a, b };
    }

    it("B ne voit aucun bureau de A (get, getForUpdate, list, count)", async () => {
      const { b } = await populated();
      await b.run(async ({ offices }) => {
        expect(await offices.get(uid("office-1"))).toBeNull();
        expect(await offices.getForUpdate(uid("office-1"))).toBeNull();
        expect(await offices.list()).toEqual([]);
        expect(await offices.count()).toBe(0);
      });
    });

    it("B ne voit aucun agent de A (get, getForUpdate, list, countByOffice)", async () => {
      const { b } = await populated();
      await b.run(async ({ agents }) => {
        expect(await agents.get(uid("agent-1"))).toBeNull();
        expect(await agents.getForUpdate(uid("agent-1"))).toBeNull();
        expect(await agents.list()).toEqual([]);
        expect(await agents.list({ officeId: uid("office-1") })).toEqual([]);
        expect(await agents.countByOffice(uid("office-1"))).toBe(0);
      });
    });

    it("B ne voit aucune tâche de A (get, list, compteurs)", async () => {
      const { b } = await populated();
      await b.run(async ({ tasks }) => {
        expect(await tasks.get(uid("task-1"))).toBeNull();
        expect(await tasks.getForUpdate(uid("task-1"))).toBeNull();
        expect(await tasks.list()).toEqual([]);
        expect(await tasks.list({ officeId: uid("office-1") })).toEqual([]);
        expect(await tasks.countOpenByAgent(uid("agent-1"))).toBe(0);
        expect(await tasks.countByOffice(uid("office-1"))).toBe(0);
        expect(await tasks.countEngagedByOffice(uid("office-1"))).toBe(0);
      });
    });

    it("B ne retrouve ni la demande d'un agent de A ni ses tâches créées (#212)", async () => {
      const { a, b } = await populated();
      const createdByAgent = {
        agentId: uid("agent-1"),
        sourceTaskId: uid("source"),
        depth: 1,
        requestId: "req-1",
      };
      await a.run(({ tasks }) => tasks.save(taskFixture({ id: uid("t-a"), createdByAgent })));
      await b.run(async ({ tasks }) => {
        expect(await tasks.findByAgentRequest("req-1")).toBeNull();
        expect(await tasks.countCreatedFromSource(uid("source"))).toBe(0);
      });
      expect((await a.run(({ tasks }) => tasks.findByAgentRequest("req-1")))?.id).toBe(uid("t-a"));
    });

    it("B ne retrouve ni les workflows ni les exécutions lancés par un agent de A (#213)", async () => {
      const { a, b } = await populated();
      await a.run(async ({ workflows, workflowRuns, tasks }) => {
        await workflows.save(
          workflowFixture({
            id: uid("wf-a"),
            createdByAgent: {
              agentId: uid("agent-1"),
              sourceTaskId: uid("source"),
              requestId: "w1",
            },
          }),
        );
        await tasks.save(taskFixture({ id: uid("t-b") }));
        await workflowRuns.save(
          runFixture({
            id: uid("run-a"),
            taskId: uid("t-b"),
            startedByAgent: {
              agentId: uid("agent-1"),
              sourceTaskId: uid("source"),
              requestId: "w2",
            },
          }),
        );
      });
      await b.run(async ({ workflows, workflowRuns }) => {
        expect(await workflows.findByAgentRequest("w1")).toBeNull();
        expect(await workflows.countCreatedFromSource(uid("source"))).toBe(0);
        expect(await workflowRuns.findByAgentRequest("w2")).toBeNull();
        expect(await workflowRuns.countStartedFromSource(uid("source"))).toBe(0);
      });
      expect((await a.run(({ workflows }) => workflows.findByAgentRequest("w1")))?.id).toBe(
        uid("wf-a"),
      );
    });

    it("B ne voit ni les profils personnalisés ni le journal de A (même avec un curseur de A)", async () => {
      const { b } = await populated();
      await b.run(async ({ customProfiles, activity }) => {
        expect(await customProfiles.list()).toEqual([]);
        expect(await activity.list({ limit: 10 })).toEqual([]);
        expect(await activity.list({ taskId: uid("task-1"), limit: 10 })).toEqual([]);
        expect(await activity.list({ before: uid("entry-1"), limit: 10 })).toEqual([]);
      });
    });

    it("B ne voit aucun livrable de A, même en filtrant sur sa tâche (#124)", async () => {
      const { a, b } = await populated();
      await b.run(async ({ deliverables }) => {
        expect(await deliverables.list({ limit: 10 })).toEqual([]);
        expect(await deliverables.list({ taskId: uid("task-1"), limit: 10 })).toEqual([]);
        expect(await deliverables.list({ text: "plan", limit: 10 })).toEqual([]);
      });
      expect(await a.run(({ deliverables }) => deliverables.list({ limit: 10 }))).toHaveLength(1);
    });

    it("B ne peut pas rattacher un livrable à la tâche de A (clé étrangère composite)", async () => {
      const { b } = await populated();
      await expect(
        b.run(({ deliverables }) => deliverables.saveAll([deliverableFixture()])),
      ).rejects.toThrow();
    });

    it("B ne voit aucun workflow de A (get, getForUpdate, list)", async () => {
      const { b } = await populated();
      await b.run(async ({ workflows }) => {
        expect(await workflows.get(uid("workflow-1"))).toBeNull();
        expect(await workflows.getForUpdate(uid("workflow-1"))).toBeNull();
        expect(await workflows.list()).toEqual([]);
      });
    });

    it("B ne voit aucune exécution de workflow de A", async () => {
      const { b } = await populated();
      await b.run(async ({ workflowRuns }) => {
        expect(await workflowRuns.get(uid("run-1"))).toBeNull();
        expect(await workflowRuns.getActiveByTask(uid("task-1"))).toBeNull();
        expect(await workflowRuns.latestByTask(uid("task-1"))).toBeNull();
        expect(await workflowRuns.listLatestByTasks([uid("task-1")])).toEqual([]);
        expect(await workflowRuns.listActive()).toEqual([]);
      });
    });

    it("B ne voit aucun outil de A, et chacun a les siens même sous le même identifiant (#116)", async () => {
      const { store, companyA, companyB } = await create();
      const a = store.forCompany(companyA);
      const b = store.forCompany(companyB);
      await a.run((tx) => tx.tools.save(toolFixture()));
      await b.run(async ({ tools }) => {
        expect(await tools.get("docs")).toBeNull();
        expect(await tools.list()).toEqual([]);
        await tools.delete("docs");
        await tools.save(toolFixture({ name: "Docs de B" }));
      });
      await a.run(async ({ tools }) => {
        expect(await tools.get("docs")).toEqual(toolFixture());
        expect(await tools.list()).toHaveLength(1);
      });
      await b.run(async ({ tools }) => {
        expect((await tools.get("docs"))?.name).toBe("Docs de B");
      });
    });

    it("B ne peut ni supprimer ni écraser les données de A", async () => {
      const { a, b } = await populated();
      await b.run(async (tx) => {
        await tx.workflows.delete(uid("workflow-1"));
        await tx.tasks.delete(uid("task-1"));
        await tx.agents.delete(uid("agent-1"));
        await tx.offices.delete(uid("office-1"));
      });
      // Écriture sous l'identifiant de A : sans effet sur la ligne de A (erreur ou non).
      await b
        .run(async (tx) => {
          await tx.offices.save(officeFixture({ name: "Piraté" }));
          await tx.tasks.save(taskFixture({ title: "Piratée" }));
          await tx.workflowRuns.save(runFixture({ status: "stopped" }));
        })
        .catch(() => undefined);
      await a.run(async (tx) => {
        expect((await tx.offices.get(uid("office-1")))?.name).toBe("Open Space");
        expect(await tx.agents.get(uid("agent-1"))).not.toBeNull();
        expect((await tx.tasks.get(uid("task-1")))?.title).not.toBe("Piratée");
        expect(await tx.tasks.get(uid("task-1"))).not.toBeNull();
        expect(await tx.workflows.get(uid("workflow-1"))).toEqual(workflowFixture());
        expect(await tx.workflowRuns.get(uid("run-1"))).toEqual(runFixture());
        expect(await tx.activity.list({ limit: 10 })).toHaveLength(1);
      });
    });

    it("A retrouve ses données intactes", async () => {
      const { a } = await populated();
      await a.run(async (tx) => {
        expect(await tx.offices.list()).toEqual([officeFixture()]);
        expect(await tx.agents.list()).toEqual([agentFixture()]);
        expect(await tx.tasks.list()).toEqual([taskFixture()]);
        expect(await tx.customProfiles.list()).toHaveLength(1);
        expect(await tx.workflows.list()).toEqual([workflowFixture()]);
        expect(await tx.workflowRuns.listActive()).toEqual([runFixture()]);
        expect(await tx.activity.list({ limit: 10 })).toHaveLength(1);
      });
    });

    it("deux entreprises peuvent occuper la même cellule de l'étage (unicité par entreprise)", async () => {
      const { store, companyA, companyB } = await create();
      await store.forCompany(companyA).run((tx) => tx.offices.save(officeFixture()));
      await expect(
        store
          .forCompany(companyB)
          .run((tx) => tx.offices.save(officeFixture({ id: uid("office-b") }))),
      ).resolves.toBeUndefined();
      // Au sein d'une même entreprise, l'unicité reste imposée.
      await expect(
        store
          .forCompany(companyA)
          .run((tx) => tx.offices.save(officeFixture({ id: uid("office-2") }))),
      ).rejects.toBeInstanceOf(SlotTakenError);
    });

    it("chaque écriture est rattachée à l'entreprise de l'unité de travail", async () => {
      const { store, companyA, companyB } = await create();
      await store.forCompany(companyB).run(async (tx) => {
        await tx.offices.save(officeFixture({ id: uid("office-b") }));
      });
      await store.forCompany(companyA).run(async (tx) => {
        expect(await tx.offices.list()).toEqual([]);
      });
      await store.forCompany(companyB).run(async (tx) => {
        expect((await tx.offices.list()).map((o) => o.id)).toEqual([uid("office-b")]);
      });
    });
  });
}

/**
 * Collision d'identifiant entre entreprises : un identifiant déjà pris par une autre entreprise
 * ne doit jamais être écrasé EN SILENCE. Spécifique aux adapters SQL (clé primaire globale) : le
 * faux en mémoire, partitionné par entreprise, n'a pas de collision possible.
 */
export function describeCrossCompanyIdCollisionContract(
  name: string,
  create: () => TwoCompanies | Promise<TwoCompanies>,
): void {
  describe(`collision d'identifiant entre entreprises : ${name}`, () => {
    async function populated() {
      const { store, companyA, companyB } = await create();
      const a = store.forCompany(companyA);
      const b = store.forCompany(companyB);
      await a.run(async (tx) => {
        await tx.offices.save(officeFixture());
        await tx.agents.save(agentFixture());
        await tx.tasks.save(taskFixture());
        await tx.customProfiles.save(profileFixture());
        await tx.workflows.save(workflowFixture());
      });
      return { a, b };
    }

    const profileFixture = () => ({
      id: uid("profile-1"),
      name: "Léa",
      jobTitle: "Relectrice",
      instructions: "Tu relis.",
      capabilities: ["read" as const],
      model: "haiku" as const,
      color: "#3b82f6",
      createdAt: 1,
    });

    it("lève une erreur explicite pour un bureau d'une autre entreprise, sans modifier la ligne", async () => {
      const { a, b } = await populated();
      await expect(
        b.run((tx) => tx.offices.save(officeFixture({ name: "Piraté" }))),
      ).rejects.toThrow(/autre entreprise/);
      await a.run(async (tx) =>
        expect((await tx.offices.get(uid("office-1")))?.name).toBe("Open Space"),
      );
    });

    it("lève une erreur explicite pour un agent d'une autre entreprise", async () => {
      const { b } = await populated();
      await expect(b.run((tx) => tx.agents.save(agentFixture()))).rejects.toThrow(
        /autre entreprise/,
      );
    });

    it("lève une erreur explicite pour une tâche d'une autre entreprise", async () => {
      const { b } = await populated();
      await expect(b.run((tx) => tx.tasks.save(taskFixture({ title: "Piratée" })))).rejects.toThrow(
        /autre entreprise/,
      );
    });

    it("lève une erreur explicite pour un profil d'une autre entreprise", async () => {
      const { b } = await populated();
      await expect(b.run((tx) => tx.customProfiles.save(profileFixture()))).rejects.toThrow(
        /autre entreprise/,
      );
    });

    it("lève une erreur explicite pour un workflow d'une autre entreprise", async () => {
      const { b } = await populated();
      await expect(b.run((tx) => tx.workflows.save(workflowFixture()))).rejects.toThrow(
        /autre entreprise/,
      );
    });

    it("la mise à jour d'une ligne de sa propre entreprise reste possible", async () => {
      const { a } = await populated();
      await expect(
        a.run((tx) => tx.tasks.save(taskFixture({ title: "Renommée" }))),
      ).resolves.toBeUndefined();
    });
  });
}
