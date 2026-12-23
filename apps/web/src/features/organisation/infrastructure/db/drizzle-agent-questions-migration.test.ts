import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

const TIMEOUT_MS = 30_000;
const OFFICE = "00000000-0000-4000-8000-0000000000f1";
const TASK = "00000000-0000-4000-8000-0000000000e1";

describe("migration 0028 : questions des agents (#327)", { timeout: TIMEOUT_MS }, () => {
  let client: PGlite;

  beforeEach(async () => {
    client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(28) });
    await insertCompany(client, TEST_COMPANY_A);
    await client.query(
      `INSERT INTO offices (company_id, id, kind, name, working_directory, seats, slot_x, slot_y, ambiance, tool_access, created_at, updated_at)
       VALUES ($1, $2, 'standard', 'Bureau', 'p', 5, 0, 0, 'light_wood', '{"mode":"inherit"}', now(), now())`,
      [TEST_COMPANY_A, OFFICE],
    );
    await client.query(
      `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
       VALUES ($1, $2, 'Ancienne', '', 'in_progress', $3, false, now(), now())`,
      [TEST_COMPANY_A, TASK, OFFICE],
    );
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  }, TIMEOUT_MS);

  afterEach(() => client.close());

  it("une tâche existante n'a ni question ni échange", async () => {
    const { rows } = await client.query(`SELECT pending_question, exchanges FROM tasks`);
    expect(rows).toEqual([{ pending_question: null, exchanges: [] }]);
  });

  it("une question n'est ouverte que sur une tâche en cours", async () => {
    const question = `'{"text":"Quoi ?","askedAt":1,"attemptId":"x"}'::jsonb`;
    await client.query(`UPDATE tasks SET pending_question = ${question}`);
    await expect(client.query(`UPDATE tasks SET status = 'todo'`)).rejects.toThrow(
      /tasks_pending_question_check/,
    );
  });
});
