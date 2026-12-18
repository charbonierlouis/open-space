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
const WORKFLOW_COLUMNS =
  "created_by_agent_id, created_by_agent_source_task_id, created_by_agent_request_id";
const RUN_COLUMNS =
  "started_by_agent_id, started_by_agent_source_task_id, started_by_agent_request_id";

const office = (company: string, id: string) =>
  `INSERT INTO offices (company_id, id, kind, name, working_directory, seats, slot_x, slot_y, ambiance, tool_access, created_at, updated_at)
   VALUES ('${company}', '${id}', 'standard', 'Bureau', 'p', 3, 0, 0, 'light_wood', '{"mode":"inherit"}', now(), now())`;

const workflow = (company: string, id: string, request?: string) =>
  `INSERT INTO workflows (company_id, id, name, description, start_step_id, max_loops, steps${
    request ? `, ${WORKFLOW_COLUMNS}` : ""
  }, created_at, updated_at)
   VALUES ('${company}', '${id}', 'W', '', 'a', 3, '[]'::jsonb${
     request ? `, '${AGENT}', '${SOURCE}', '${request}'` : ""
   }, now(), now())`;

const task = (company: string, id: string, officeId: string) =>
  `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
   VALUES ('${company}', '${id}', 'T', '', 'backlog', '${officeId}', false, now(), now())`;

const run = (company: string, id: string, taskId: string, status: string, request?: string) =>
  `INSERT INTO workflow_runs (company_id, id, task_id, workflow_id, steps, max_loops, current_step_id, loops, status, history${
    request ? `, ${RUN_COLUMNS}` : ""
  }, created_at, updated_at)
   VALUES ('${company}', '${id}', '${taskId}', 'wf', '[]'::jsonb, 3, 'a', 0, '${status}', '[]'::jsonb${
     request ? `, '${AGENT}', '${SOURCE}', '${request}'` : ""
   }, now(), now())`;

const T1 = "00000000-0000-4000-8000-000000000001";
const T2 = "00000000-0000-4000-8000-000000000002";
const T3 = "00000000-0000-4000-8000-000000000003";
const W1 = "00000000-0000-4000-8000-0000000000d1";
const W2 = "00000000-0000-4000-8000-0000000000d2";
const R1 = "00000000-0000-4000-8000-0000000000e1";
const R2 = "00000000-0000-4000-8000-0000000000e2";

describe(
  "migration 0023 : workflows créés et lancés par un agent (#213)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("les workflows et exécutions existants n'ont aucune trace (NULL), sans perdre leurs données", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(23) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(office(TEST_COMPANY_ID, OFFICE));
      await client.query(task(TEST_COMPANY_ID, T1, OFFICE));
      await client.query(workflow(TEST_COMPANY_ID, W1));
      await client.query(run(TEST_COMPANY_ID, R1, T1, "running"));

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const workflows = await client.query<Record<string, unknown>>(
        `SELECT name, ${WORKFLOW_COLUMNS} FROM workflows`,
      );
      expect(workflows.rows).toEqual([
        {
          name: "W",
          created_by_agent_id: null,
          created_by_agent_source_task_id: null,
          created_by_agent_request_id: null,
        },
      ]);
      const runs = await client.query<Record<string, unknown>>(
        `SELECT status, ${RUN_COLUMNS} FROM workflow_runs`,
      );
      expect(runs.rows).toEqual([
        {
          status: "running",
          started_by_agent_id: null,
          started_by_agent_source_task_id: null,
          started_by_agent_request_id: null,
        },
      ]);
      await client.close();
    });

    it("stocke la trace d'un agent, refuse une trace incomplète", async () => {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(office(TEST_COMPANY_ID, OFFICE));
      await client.query(task(TEST_COMPANY_ID, T1, OFFICE));
      await client.query(workflow(TEST_COMPANY_ID, W1, "w-req-1"));
      await client.query(run(TEST_COMPANY_ID, R1, T1, "running", "r-req-1"));
      await expect(
        client.query(`UPDATE workflows SET created_by_agent_request_id = NULL`),
      ).rejects.toThrow(/workflows_created_by_agent_check/);
      await expect(
        client.query(`UPDATE workflow_runs SET started_by_agent_source_task_id = NULL`),
      ).rejects.toThrow(/workflow_runs_started_by_agent_check/);
      await client.close();
    });

    it("garantit un seul workflow et une seule exécution par requestId et par entreprise", async () => {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_A);
      await insertCompany(client, TEST_COMPANY_B);
      await client.query(office(TEST_COMPANY_A, OFFICE));
      await client.query(office(TEST_COMPANY_B, OFFICE_B));
      await client.query(task(TEST_COMPANY_A, T1, OFFICE));
      await client.query(task(TEST_COMPANY_A, T2, OFFICE));
      await client.query(task(TEST_COMPANY_B, T3, OFFICE_B));
      await client.query(workflow(TEST_COMPANY_A, W1, "w-req"));
      await expect(client.query(workflow(TEST_COMPANY_A, W2, "w-req"))).rejects.toThrow(
        /workflows_created_by_agent_request_unique/,
      );
      await client.query(run(TEST_COMPANY_A, R1, T1, "completed", "r-req"));
      await expect(client.query(run(TEST_COMPANY_A, R2, T2, "completed", "r-req"))).rejects.toThrow(
        /workflow_runs_started_by_agent_request_unique/,
      );
      // Une autre entreprise peut employer le même requestId (jamais d'information qui fuit).
      await client.query(workflow(TEST_COMPANY_B, W2, "w-req"));
      await client.query(run(TEST_COMPANY_B, R2, T3, "completed", "r-req"));
      await client.close();
    });
  },
);
