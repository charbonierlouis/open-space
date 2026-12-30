import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uid } from "../../../../testing/organisation-repository-contract";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

describe(
  "migration 0033 : date de fin d'une tâche (#449)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    let client: PGlite;
    const insertTask = (id: string, status: string) =>
      client.query(
        `INSERT INTO tasks (id, company_id, title, description, status, office_id, result_truncated, created_at, updated_at)
       VALUES ('${uid(id)}', '${TEST_COMPANY_A}', '${id}', '', '${status}', '${uid("office-a")}', false, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z')`,
      );

    beforeAll(async () => {
      client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(33) });
      await insertCompany(client, TEST_COMPANY_A);
      await client.query(
        `INSERT INTO offices (id, company_id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${uid("office-a")}', '${TEST_COMPANY_A}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
      );
      await insertTask("finie", "done");
      await insertTask("relue", "review");
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    }, HEAVY_PGLITE_TIMEOUT_MS);

    afterAll(() => client.close());

    it("date la fin des tâches déjà terminées de leur dernière modification, sans rien changer d'autre", async () => {
      const { rows } = await client.query(
        "SELECT title, status, completed_at = updated_at AS dated, updated_at = '2026-01-02T00:00:00Z' AS untouched FROM tasks ORDER BY title",
      );
      expect(rows).toEqual([
        { title: "finie", status: "done", dated: true, untouched: true },
        { title: "relue", status: "review", dated: null, untouched: true },
      ]);
    });
  },
);
