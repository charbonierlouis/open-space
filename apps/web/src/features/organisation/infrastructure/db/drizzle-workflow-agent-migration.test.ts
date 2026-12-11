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

const OFFICE = "00000000-0000-4000-8000-000000000001";
const TASK = "00000000-0000-4000-8000-000000000002";
const AGENT_DEV = "00000000-0000-4000-8000-0000000000a1";
const AGENT_REV = "00000000-0000-4000-8000-0000000000a2";

const legacySteps = [
  {
    id: "write",
    type: "work",
    title: "Écrire",
    instructions: "Écris.",
    role: "developer",
    next: { kind: "step", stepId: "review" },
  },
  {
    id: "review",
    type: "check",
    title: "Relire",
    instructions: "Relis.",
    role: "reviewer",
    onOk: { kind: "end" },
    onKo: { kind: "step", stepId: "write" },
  },
];

// Rejouer les migrations dans PGlite est lent sur un poste chargé.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

describe(
  "migration 0012 : une étape désigne un agent, plus un rôle",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("workflows existants : le rôle disparaît, l'agent est nul (« à réparer »), rien d'autre ne bouge", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      // Base « avant » : jusqu'à la migration des exécutions de workflow (0011) comprise.
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(12) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(
        `INSERT INTO workflows (id, company_id, name, description, start_step_id, max_loops, steps, created_at, updated_at)
       VALUES ('00000000-0000-4000-8000-0000000000f1', '${TEST_COMPANY_ID}', 'Ancien', 'D', 'write', 3,
               '${JSON.stringify(legacySteps)}'::jsonb, now(), now())`,
      );

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const { rows } = await client.query<{ name: string; steps: Record<string, unknown>[] }>(
        "SELECT name, steps FROM workflows",
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toBe("Ancien");
      expect(rows[0]?.steps).toEqual(
        legacySteps.map((step) => ({ ...withoutRole(step), agentId: null })),
      );
      await client.close();
    });

    it("exécutions existantes : chaque étape de l'instantané reprend l'agent affecté à son rôle, sans perte", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(12) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.exec(`
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'T', '', 'in_progress', '${OFFICE}', false, now(), now());
    `);
      await client.query(
        `INSERT INTO workflow_runs (id, company_id, task_id, workflow_id, steps, max_loops, assignments,
         current_step_id, loops, status, history, created_at, updated_at)
       VALUES ('00000000-0000-4000-8000-0000000000f2', '${TEST_COMPANY_ID}', '${TASK}', 'dev-reviewed', '${JSON.stringify(legacySteps)}'::jsonb, 3,
               '${JSON.stringify({ developer: AGENT_DEV, reviewer: AGENT_REV })}'::jsonb,
               'write', 0, 'running', '[]'::jsonb, now(), now())`,
      );

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const { rows } = await client.query<{
        steps: Record<string, unknown>[];
        current_step_id: string;
      }>("SELECT steps, current_step_id FROM workflow_runs");
      expect(rows[0]?.current_step_id).toBe("write");
      expect(rows[0]?.steps).toEqual([
        { ...withoutRole(legacySteps[0]), agentId: AGENT_DEV },
        { ...withoutRole(legacySteps[1]), agentId: AGENT_REV },
      ]);
      // L'affectation se déduit des étapes : la colonne n'existe plus.
      await expect(client.query("SELECT assignments FROM workflow_runs")).rejects.toThrow();
      await client.close();
    });
  },
);

function withoutRole(step: Record<string, unknown> | undefined) {
  const { role: _role, ...rest } = step ?? {};
  void _role;
  return rest;
}
