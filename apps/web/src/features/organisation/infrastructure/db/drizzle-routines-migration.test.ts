import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_ID,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

// Rejouer les migrations dans PGlite est lent sur un poste chargé.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const OFFICE = "00000000-0000-4000-8000-000000000001";
const AGENT = "00000000-0000-4000-8000-0000000000a1";
const TASK = "00000000-0000-4000-8000-000000000003";
const ROUTINE = "00000000-0000-4000-8000-0000000000b1";

describe("migration 0016 : routines (#122)", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  it("ajoute les tables et les colonnes sans toucher aux tâches existantes", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    // Base « avant » : les 16 premières migrations (0000 à 0015).
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(16) });
    await insertCompany(client, TEST_COMPANY_ID);
    await client.exec(`
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
      INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'Ancienne tâche', '', 'todo', '${OFFICE}', false, now(), now());
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const tasks = await client.query<{
      title: string;
      routine_id: string | null;
      routine_manual: boolean;
    }>("SELECT title, routine_id, routine_manual FROM tasks");
    expect(tasks.rows).toEqual([
      { title: "Ancienne tâche", routine_id: null, routine_manual: false },
    ]);
    expect((await client.query("SELECT * FROM routines")).rows).toEqual([]);
    expect((await client.query("SELECT * FROM routine_skips")).rows).toEqual([]);
    await client.close();
  });

  describe("schéma", () => {
    async function migrated() {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.exec(`
        INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
          VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
        INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, office_id, appearance, created_at, updated_at)
          VALUES ('${TEST_COMPANY_ID}', '${AGENT}', 'Ada', 'Dev', 'p', '{}', 'ask_always', '', '${OFFICE}', '{"color":"#fff"}', now(), now());
      `);
      return client;
    }

    const insertRoutine = (
      override: {
        status?: string;
        kind?: string;
        agent?: string | null;
        workflow?: string | null;
        policy?: string;
      } = {},
    ) => {
      const { status = "active", kind = "agent", policy = "run_once" } = override;
      const agent =
        override.agent === undefined
          ? `'${AGENT}'`
          : override.agent === null
            ? "NULL"
            : `'${override.agent}'`;
      const workflow =
        override.workflow === undefined || override.workflow === null
          ? "NULL"
          : `'${override.workflow}'`;
      return `INSERT INTO routines (id, company_id, title, description, office_id, assignee_kind, assignee_agent_id, assignee_workflow_id, schedule, time_zone, starts_at, ends_at, missed_policy, status, next_due_at, created_at, updated_at)
        VALUES ('${ROUTINE}', '${TEST_COMPANY_ID}', 'Rapport', '', '${OFFICE}', '${kind}', ${agent}, ${workflow}, '{"kind":"daily","time":{"hour":8,"minute":0}}', 'Europe/Paris', now(), NULL, '${policy}', '${status}', now(), now(), now())`;
    };

    it("refuse un état, une politique ou un destinataire incohérents (filets SQL)", async () => {
      const client = await migrated();
      await expect(client.exec(insertRoutine({ status: "zombie" }))).rejects.toThrow();
      await expect(client.exec(insertRoutine({ policy: "twice" }))).rejects.toThrow();
      await expect(client.exec(insertRoutine({ kind: "agent", agent: null }))).rejects.toThrow();
      await expect(client.exec(insertRoutine({ kind: "ceo", agent: AGENT }))).rejects.toThrow();
      await expect(
        client.exec(insertRoutine({ kind: "workflow", agent: null, workflow: null })),
      ).rejects.toThrow();
      await client.exec(insertRoutine({ kind: "workflow", agent: null, workflow: "wf" }));
      await client.close();
    });

    it("une échéance ne crée qu'une tâche : unicité (routine, échéance) sur les tâches", async () => {
      const client = await migrated();
      await client.exec(insertRoutine());
      const task = (
        id: string,
        due: string,
      ) => `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, routine_id, routine_due_at, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${id}', 'T', '', 'todo', '${OFFICE}', false, '${ROUTINE}', '${due}', now(), now())`;
      await client.exec(task("00000000-0000-4000-8000-000000000011", "2026-01-05T07:00:00Z"));
      await expect(
        client.exec(task("00000000-0000-4000-8000-000000000012", "2026-01-05T07:00:00Z")),
      ).rejects.toThrow();
      await client.exec(task("00000000-0000-4000-8000-000000000012", "2026-01-12T07:00:00Z"));
      await client.close();
    });

    it("les exécutions manuelles sont hors de l'unicité : elles ne bloquent jamais la répartition", async () => {
      const client = await migrated();
      await client.exec(insertRoutine());
      const task = (
        id: string,
        manual: boolean,
      ) => `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, routine_id, routine_due_at, routine_manual, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${id}', 'T', '', 'todo', '${OFFICE}', false, '${ROUTINE}', '2026-01-05T07:00:00Z', ${manual}, now(), now())`;
      await client.exec(task("00000000-0000-4000-8000-000000000011", true));
      // Une exécution programmée à la même seconde qu'une manuelle : acceptée.
      await client.exec(task("00000000-0000-4000-8000-000000000012", false));
      // Deux manuelles à la même seconde : acceptées aussi.
      await client.exec(task("00000000-0000-4000-8000-000000000013", true));
      // Mais jamais deux programmées pour la même échéance.
      await expect(
        client.exec(task("00000000-0000-4000-8000-000000000014", false)),
      ).rejects.toThrow();
      await client.close();
    });

    it("le lien d'une tâche est complet (routine et échéance vont ensemble)", async () => {
      const client = await migrated();
      await client.exec(insertRoutine());
      await expect(
        client.exec(`INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, routine_id, created_at, updated_at)
          VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'T', '', 'todo', '${OFFICE}', false, '${ROUTINE}', now(), now())`),
      ).rejects.toThrow();
      await client.close();
    });

    it("une échéance sautée n'est tracée qu'une fois par routine", async () => {
      const client = await migrated();
      await client.exec(insertRoutine());
      const skip = (
        reason = "computer_off",
        count = 1,
      ) => `INSERT INTO routine_skips (company_id, routine_id, due_at, reason, missed_count, created_at)
        VALUES ('${TEST_COMPANY_ID}', '${ROUTINE}', '2026-01-05T07:00:00Z', '${reason}', ${count}, now())`;
      await client.exec(skip());
      await expect(client.exec(skip())).rejects.toThrow();
      await client.exec("DELETE FROM routine_skips");
      await expect(client.exec(skip("autre"))).rejects.toThrow();
      await expect(client.exec(skip("computer_off", 0))).rejects.toThrow();
      await client.close();
    });
  });
});
