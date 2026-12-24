import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uid } from "../../../../testing/organisation-repository-contract";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;
const ROLLBACK = fileURLToPath(
  new URL("../../../../../scripts/rollback-group-tasks.sql", import.meta.url),
);

describe("migration 0032 : groupe d'une tâche (#415)", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  let client: PGlite;
  const insertOffice = (company: string, id: string) =>
    client.query(
      `INSERT INTO offices (id, company_id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${uid(id)}', '${company}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
    );
  const insertGroup = (company: string, id: string, office: string) =>
    client.query(
      `INSERT INTO agent_groups (id, company_id, office_id, name, normalized_name, created_at, updated_at)
       VALUES ('${uid(id)}', '${company}', '${uid(office)}', 'Devs', 'devs', now(), now())`,
    );
  const insertTask = (id: string, status: string, group?: string) =>
    client.query(
      `INSERT INTO tasks (id, company_id, title, description, status, office_id, result_truncated, created_at, updated_at${group ? ", group_id" : ""})
       VALUES ('${uid(id)}', '${TEST_COMPANY_A}', '${id}', '', '${status}', '${uid("office-a")}', false, now(), now()${group ? `, '${uid(group)}'` : ""})`,
    );

  beforeAll(async () => {
    client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(32) });
    await insertCompany(client, TEST_COMPANY_A);
    await insertCompany(client, TEST_COMPANY_B);
    await insertOffice(TEST_COMPANY_A, "office-a");
    await insertOffice(TEST_COMPANY_B, "office-b");
    await insertGroup(TEST_COMPANY_A, "group-a", "office-a");
    await insertGroup(TEST_COMPANY_B, "group-b", "office-b");
    await insertTask("avant", "todo");
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  }, HEAVY_PGLITE_TIMEOUT_MS);

  afterAll(() => client.close());

  it("les tâches existantes n'ont pas de groupe et gardent leur statut", async () => {
    const { rows } = await client.query("SELECT status, group_id FROM tasks");
    expect(rows).toEqual([{ status: "todo", group_id: null }]);
  });

  it("refuse le groupe d'une autre entreprise", async () => {
    await expect(insertTask("vol", "todo", "group-b")).rejects.toThrow();
  });

  it("retour arrière : seules les tâches de groupe sans agent retournent au backlog", async () => {
    await insertTask("attend", "todo", "group-a");
    await insertTask("relue", "review", "group-a");
    await client.exec(readFileSync(ROLLBACK, "utf8"));
    const { rows } = await client.query("SELECT title, status FROM tasks ORDER BY title");
    expect(rows).toEqual([
      { title: "attend", status: "backlog" },
      { title: "avant", status: "todo" },
      { title: "relue", status: "review" },
    ]);
  });
});
