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

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const agent = (id: string, levels?: string) =>
  `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, ${levels ? "connector_levels, " : ""}created_at, updated_at)
   VALUES ('${TEST_COMPANY_ID}', '${id}', 'Ada', 'Dev', '', '{Read}', 'ask_always', '', '{"color":"#112233"}', NULL, ${levels ? `'${levels}', ` : ""}now(), now())`;

describe(
  "migration 0020 : niveaux par connecteur d'un agent (#207)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("les agents existants n'ont aucun réglage (NULL), sans perdre leurs données", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(20) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(agent("00000000-0000-4000-8000-0000000000a1"));

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const { rows } = await client.query<{ allowed_tools: string[]; connector_levels: null }>(
        "SELECT allowed_tools, connector_levels FROM agents",
      );
      expect(rows).toEqual([{ allowed_tools: ["Read"], connector_levels: null }]);
      await client.close();
    });

    it("stocke un objet identifiant → niveau", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(agent("00000000-0000-4000-8000-0000000000b1", '{"jira":"auto"}'));
      const { rows } = await client.query<{ connector_levels: unknown }>(
        "SELECT connector_levels FROM agents",
      );
      expect(rows).toEqual([{ connector_levels: { jira: "auto" } }]);
      await client.close();
    });
  },
);
