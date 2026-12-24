import { PGlite } from "@electric-sql/pglite";
import type { StepVerdict } from "@open-space/shared/domain";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeClock } from "../../../../testing/fake-clock";
import { uid } from "../../../../testing/organisation-repository-contract";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import { ApplyTaskLifecycleEvent } from "../../application/apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "../../application/claim-tasks-for-dispatch";
import { StartWorkflowRun } from "../../application/start-workflow-run";
import type { TaskAssignment } from "../../domain/dispatch";
import { findDefaultWorkflow } from "../../domain/default-workflows";
import type { Workflow } from "../../domain/workflow";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_ID,
  createPgliteDatabase,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

// Essai du workflow d'exemple (#73) sur le vrai schéma (PGlite, migrations réelles) : les cas
// d'usage serveur, les dépôts Drizzle et les transactions, sans faux en mémoire. Le bridge et le
// SDK sont remplacés par l'événement « terminé » que le navigateur relaierait.

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;
beforeAll(async () => {
  database = await createPgliteDatabase();
});
afterAll(async () => {
  removeTemporaryMigrationFolders();
  await database.close();
});

const USAGE = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.1,
  durationMs: 10,
  numTurns: 1,
};
const OK: StepVerdict = { outcome: "ok", comment: "Bon.", missing: false };
const KO: StepVerdict = { outcome: "ko", comment: "Renommer.", missing: false };

const [OFFICE_DEV, OFFICE_REV] = [uid("office-dev"), uid("office-rev")];
const AGENTS = {
  developer: uid("agent-dev"),
  reviewer: uid("agent-rev"),
  "security-reviewer": uid("agent-sec"),
  "qa-tester": uid("agent-qa"),
};
const TASK = uid("task-1");
const EXAMPLE = uid("wf-example");
const AGENT_OF: Record<string, string> = {
  review: AGENTS.reviewer,
  security: AGENTS["security-reviewer"],
  qa: AGENTS["qa-tester"],
};
/** Le workflow d'exemple de #16, recopié en workflow de l'entreprise avec un agent par étape. */
const exampleWorkflow = (): Workflow => {
  const source = findDefaultWorkflow("dev-reviewed-tested") as Workflow;
  return {
    ...source,
    id: EXAMPLE,
    origin: "custom",
    steps: source.steps.map((step) => ({
      ...step,
      agentId: AGENT_OF[step.id] ?? AGENTS.developer,
    })),
  };
};

async function setup() {
  await database.reset();
  const uow = new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
  await uow.run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE_DEV, workingDirectory: "dev" }));
    await tx.offices.save(
      officeFixture({ id: OFFICE_REV, workingDirectory: "rev", slot: { x: 1, y: 0 } }),
    );
    await tx.agents.save(agentFixture({ id: AGENTS.developer, name: "Dev", officeId: OFFICE_DEV }));
    await tx.agents.save(agentFixture({ id: AGENTS.reviewer, name: "Rev", officeId: OFFICE_REV }));
    await tx.agents.save(
      agentFixture({ id: AGENTS["security-reviewer"], name: "Sec", officeId: OFFICE_REV }),
    );
    await tx.agents.save(
      agentFixture({ id: AGENTS["qa-tester"], name: "Qa", officeId: OFFICE_DEV }),
    );
    await tx.workflows.save(exampleWorkflow());
    await tx.tasks.save(
      taskFixture({ id: TASK, officeId: OFFICE_DEV, agentId: null, status: "backlog" }),
    );
  });
  // Identifiants UUID valides et uniques (les colonnes sont des `uuid`).
  let counter = 0;
  const uuids = {
    newId: () => `00000000-0000-4000-8000-${String(++counter + 100).padStart(12, "0")}`,
  };
  const clock = new FakeClock(1_000);
  const deps = [uow, uuids, clock] as const;
  return { uow, deps };
}

// Rejouer les migrations dans PGlite est lent sur un poste chargé.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

describe(
  "workflow d'exemple sur PGlite (vraies migrations, transactions)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("de bout en bout : KO à la relecture, retour au Développeur, QA OK, tâche « À valider »", async () => {
      const { uow, deps } = await setup();
      const started = await new StartWorkflowRun(...deps).execute(TASK, {
        workflowId: EXAMPLE,
      });
      expect(started.ok).toBe(true);

      const visited: string[] = [];
      const step = async (verdict?: StepVerdict, result = "Résultat") => {
        const claimed = await new ClaimTasksForDispatch(...deps).execute(5);
        if (!claimed.ok) throw new Error(claimed.error.message);
        const [assignment] = claimed.value as TaskAssignment[];
        if (!assignment) throw new Error("Aucune étape à lancer.");
        const run = await uow.run((tx) => tx.workflowRuns.getActiveByTask(TASK));
        visited.push(run?.currentStepId ?? "?");
        const outcome = await new ApplyTaskLifecycleEvent(...deps).execute({
          type: "completed",
          taskId: TASK,
          agentId: assignment.agent.id,
          attemptId: assignment.attemptId,
          result,
          resultTruncated: false,
          usage: USAGE,
          ...(verdict && { verdict }),
        });
        expect(outcome).toMatchObject({ ok: true, value: { outcome: "applied" } });
        return assignment;
      };

      await step(undefined, "Code v1");
      await step(KO, "Relecture 1");
      const fix = await step(undefined, "Code v2");
      expect(fix.agent.id).toBe(AGENTS.developer);
      expect(fix.prompt).toContain("Renommer.");
      await step(OK);
      await step(OK);
      const last = await step(OK, "Rapport QA");
      expect(last.stepKind).toBe("check");
      expect(visited).toEqual(["develop", "review", "fix-review", "review", "security", "qa"]);

      const { task, run, active } = await uow.run(async (tx) => ({
        task: await tx.tasks.get(TASK),
        run: await tx.workflowRuns.latestByTask(TASK),
        active: await tx.workflowRuns.getActiveByTask(TASK),
      }));
      expect(active).toBeNull();
      expect(run).toMatchObject({ status: "completed", loops: 1 });
      expect(run?.history).toHaveLength(6);
      expect(task).toMatchObject({ status: "review", result: "Code v2", attempt: null });

      // Fin rejouée : ignorée, rien ne bouge.
      const replay = await new ApplyTaskLifecycleEvent(...deps).execute({
        type: "completed",
        taskId: TASK,
        agentId: last.agent.id,
        attemptId: last.attemptId,
        result: "Rapport QA",
        resultTruncated: false,
        usage: USAGE,
        verdict: OK,
      });
      expect(replay).toMatchObject({ ok: true, value: { outcome: "ignored" } });
    });

    it("étape confiée à un groupe (#417) : relue avec son groupe, tenue par le membre libre", async () => {
      const { uow, deps } = await setup();
      const group = uid("group-dev");
      await uow.run(async (tx) => {
        await tx.agentGroups.save(
          agentGroupFixture({
            id: group,
            officeId: OFFICE_DEV,
            memberIds: [AGENTS.developer, AGENTS["qa-tester"]],
          }),
        );
        const flow = exampleWorkflow();
        await tx.workflows.save({
          ...flow,
          steps: flow.steps.map((step) =>
            step.id === "develop" ? { ...step, agentId: null, groupId: group } : step,
          ),
        });
        await tx.tasks.save(
          taskFixture({
            id: uid("busy"),
            officeId: OFFICE_DEV,
            agentId: AGENTS.developer,
            status: "in_progress",
            attempt: { id: uid("attempt"), claimedAt: 1_000 },
          }),
        );
      });
      const started = await new StartWorkflowRun(...deps).execute(TASK, { workflowId: EXAMPLE });
      expect(started.ok).toBe(true);
      expect(await uow.run((tx) => tx.tasks.get(TASK))).toMatchObject({
        status: "in_progress",
        agentId: null,
        groupId: group,
      });
      const claimed = await new ClaimTasksForDispatch(...deps).execute(5);
      expect(claimed).toMatchObject({ ok: true, value: [{ agent: { id: AGENTS["qa-tester"] } }] });
      const run = await uow.run((tx) => tx.workflowRuns.getActiveByTask(TASK));
      expect(run?.steps[0]).toMatchObject({ agentId: null, groupId: group });
      expect(run?.steps[1]).not.toHaveProperty("groupId");
      expect(run?.history).toMatchObject([{ agentId: AGENTS["qa-tester"], issue: "running" }]);
    });

    it("un seul workflow actif par tâche, même contre l'index unique de la base", async () => {
      const { uow, deps } = await setup();
      await new StartWorkflowRun(...deps).execute(TASK, {
        workflowId: EXAMPLE,
      });
      const second = await new StartWorkflowRun(...deps).execute(TASK, {
        workflowId: EXAMPLE,
      });
      expect(second).toMatchObject({ ok: false, error: { code: "workflow_run_active" } });
      expect(await uow.run((tx) => tx.workflowRuns.listActive())).toHaveLength(1);
    });
  },
);

describe("migration 0011 : données existantes", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  it("s'applique sur une base qui contient déjà des tâches, sans rien perdre", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(11) });
    await client.exec(`
      INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', 'E', 'u', false, now(), now());
      INSERT INTO offices (id, company_id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${OFFICE_DEV}', '${TEST_COMPANY_ID}', 'O', 'o', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO tasks (id, company_id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TASK}', '${TEST_COMPANY_ID}', 'T', '', 'todo', '${OFFICE_DEV}', false, now(), now());
    `);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    expect((await client.query("SELECT title FROM tasks")).rows).toEqual([{ title: "T" }]);
    expect((await client.query("SELECT count(*)::int AS n FROM workflow_runs")).rows).toEqual([
      { n: 0 },
    ]);
    await client.close();
  });
});
