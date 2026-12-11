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

// Rejoue toute la chaîne de migrations en PGlite : plus lent quand la CI exécute en parallèle
// d'autres suites coûteuses. Délai propre, sans toucher au défaut.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const agent = (id: string, extra = "") =>
  `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, ${extra ? "requestable_tools, " : ""}created_at, updated_at)
   VALUES ('${TEST_COMPANY_ID}', '${id}', 'Ada', 'Dev', '', '{Read}', 'ask_always', '', '{"color":"#112233"}', NULL, ${extra ? `${extra}, ` : ""}now(), now())`;

describe(
  "migration 0019 : outils qu'un agent peut demander (#69)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("les agents existants gardent l'ancien comportement (NULL), sans perdre leurs données", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      // Base « avant » : jusqu'à la migration 0018 comprise (19 migrations).
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(19) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(agent("00000000-0000-4000-8000-0000000000a1"));

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const { rows } = await client.query<{ allowed_tools: string[]; requestable_tools: null }>(
        "SELECT allowed_tools, requestable_tools FROM agents",
      );
      expect(rows).toEqual([{ allowed_tools: ["Read"], requestable_tools: null }]);
      await client.close();
    });

    it("distingue NULL (ancien comportement), liste vide (rien à demander) et liste", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.query(agent("00000000-0000-4000-8000-0000000000b1", "'{}'"));
      await client.query(agent("00000000-0000-4000-8000-0000000000b2", "'{Edit,Bash}'"));
      await client.query(agent("00000000-0000-4000-8000-0000000000b3"));

      const { rows } = await client.query<{ id: string; requestable_tools: string[] | null }>(
        "SELECT id, requestable_tools FROM agents ORDER BY id",
      );
      expect(rows.map((row) => row.requestable_tools)).toEqual([[], ["Edit", "Bash"], null]);
      await client.close();
    });
  },
);
