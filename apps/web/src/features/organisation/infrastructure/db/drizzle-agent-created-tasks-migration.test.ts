import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  TEST_COMPANY_ID,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const OFFICE = "00000000-0000-4000-8000-0000000000f1";
const OFFICE_B = "00000000-0000-4000-8000-0000000000f2";
const AGENT = "00000000-0000-4000-8000-0000000000a1";
const SOURCE = "00000000-0000-4000-8000-0000000000b1";

const office = (company: string, id: string) =>
  `INSERT INTO offices (company_id, id, kind, name, working_directory, seats, slot_x, slot_y, ambiance, tool_access, created_at, updated_at)
   VALUES ('${company}', '${id}', 'standard', 'Bureau', 'p', 3, 0, 0, 'light_wood', '{"mode":"inherit"}', now(), now())`;

const task = (
  company: string,
  id: string,
  createdBy?: { request: string; depth?: number },
  officeId = OFFICE,
) =>
  `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated${
    createdBy
      ? ", created_by_agent_id, created_by_agent_source_task_id, created_by_agent_depth, created_by_agent_request_id"
      : ""
  }, created_at, updated_at)
   VALUES ('${company}', '${id}', 'T', '', 'backlog', '${officeId}', false${
     createdBy ? `, '${AGENT}', '${SOURCE}', ${createdBy.depth ?? 1}, '${createdBy.request}'` : ""
   }, now(), now())`;

describe(
  "migration 0022 : tâches créées par un agent (#212)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("les tâches existantes n'ont aucune trace (NULL), sans perdre leurs données", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(22) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(office(TEST_COMPANY_ID, OFFICE));
      await client.query(
        `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '${SOURCE}', 'Avant', '', 'backlog', '${OFFICE}', false, now(), now())`,
      );

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const { rows } = await client.query<Record<string, unknown>>(
        "SELECT title, created_by_agent_id, created_by_agent_source_task_id, created_by_agent_depth, created_by_agent_request_id FROM tasks",
      );
      expect(rows).toEqual([
        {
          title: "Avant",
          created_by_agent_id: null,
          created_by_agent_source_task_id: null,
          created_by_agent_depth: null,
          created_by_agent_request_id: null,
        },
      ]);
      await client.close();
    });

    it("stocke la trace d'un agent, refuse une trace incomplète ou une profondeur nulle", async () => {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(office(TEST_COMPANY_ID, OFFICE));
      await client.query(
        task(TEST_COMPANY_ID, "00000000-0000-4000-8000-000000000001", { request: "r1" }),
      );
      const { rows } = await client.query<{ created_by_agent_depth: number }>(
        "SELECT created_by_agent_depth FROM tasks",
      );
      expect(rows).toEqual([{ created_by_agent_depth: 1 }]);
      await expect(
        client.query(`UPDATE tasks SET created_by_agent_request_id = NULL`),
      ).rejects.toThrow(/tasks_created_by_agent_check/);
      await expect(
        client.query(
          task(TEST_COMPANY_ID, "00000000-0000-4000-8000-000000000002", {
            request: "r2",
            depth: 0,
          }),
        ),
      ).rejects.toThrow(/tasks_created_by_agent_check/);
      await client.close();
    });

    it("garantit une seule tâche par requestId et par entreprise", async () => {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_A);
      await insertCompany(client, TEST_COMPANY_B);
      await client.query(office(TEST_COMPANY_A, OFFICE));
      await client.query(office(TEST_COMPANY_B, OFFICE_B));
      await client.query(
        task(TEST_COMPANY_A, "00000000-0000-4000-8000-000000000001", { request: "r1" }),
      );
      await expect(
        client.query(
          task(TEST_COMPANY_A, "00000000-0000-4000-8000-000000000002", { request: "r1" }),
        ),
      ).rejects.toThrow(/tasks_created_by_agent_request_unique/);
      // Une autre entreprise peut employer le même requestId (jamais d'information qui fuit).
      await client.query(
        task(TEST_COMPANY_B, "00000000-0000-4000-8000-000000000003", { request: "r1" }, OFFICE_B),
      );
      await client.close();
    });
  },
);
