import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_ID,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

const OFFICE = "00000000-0000-4000-8000-000000000001";
const AGENT = "00000000-0000-4000-8000-000000000002";

// Rejouer les migrations dans PGlite est lent sur un poste chargé.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

describe(
  "migration 0013 : catalogue d'outils et accès en cascade (#116)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("bureaux et agents existants : accès inherit, rien d'autre ne change", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      // Base « avant » : jusqu'à la migration 0012 comprise (13 migrations).
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(13) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.exec(`
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
      INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${AGENT}', 'Ada', 'Dev', 'Tu es Ada.', ARRAY['Read'], 'ask_always', '', '{"color":"#112233"}'::jsonb, '${OFFICE}', now(), now());
    `);

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const offices = await client.query<{ name: string; tool_access: unknown }>(
        "SELECT name, tool_access FROM offices",
      );
      expect(offices.rows).toEqual([{ name: "Studio", tool_access: { mode: "inherit" } }]);
      const agents = await client.query<{
        name: string;
        allowed_tools: string[];
        tool_access: unknown;
      }>("SELECT name, allowed_tools, tool_access FROM agents");
      expect(agents.rows).toEqual([
        { name: "Ada", allowed_tools: ["Read"], tool_access: { mode: "inherit" } },
      ]);
      // Aucun outil n'existe encore : « inherit » ne change rien.
      const tools = await client.query("SELECT * FROM company_tools");
      expect(tools.rows).toEqual([]);
      await client.close();
    });

    describe("table company_tools", () => {
      async function migrated() {
        const client = new PGlite();
        await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
        await insertCompany(client, TEST_COMPANY_ID);
        await insertCompany(client, TEST_COMPANY_A);
        return client;
      }
      const insert = (company: string, id: string, kind = "connector", transport = "'http'") =>
        `INSERT INTO company_tools (company_id, id, kind, name, transport, url)
       VALUES ('${company}', '${id}', '${kind}', 'N', ${transport}, 'https://x.example.com')`;

      it("l'identifiant est unique par entreprise, pas globalement", async () => {
        const client = await migrated();
        await client.exec(insert(TEST_COMPANY_ID, "docs"));
        await client.exec(insert(TEST_COMPANY_A, "docs"));
        await expect(client.exec(insert(TEST_COMPANY_ID, "docs"))).rejects.toThrow();
        await client.close();
      });

      it("exige une entreprise existante (clé étrangère)", async () => {
        const client = await migrated();
        await expect(
          client.exec(insert("00000000-0000-4000-8000-0000000000ff", "docs")),
        ).rejects.toThrow();
        await client.close();
      });

      it("refuse un type ou un transport inconnu (filet SQL)", async () => {
        const client = await migrated();
        await expect(client.exec(insert(TEST_COMPANY_ID, "a", "skill"))).rejects.toThrow();
        await expect(
          client.exec(insert(TEST_COMPANY_ID, "b", "connector", "'ws'")),
        ).rejects.toThrow();
        await client.close();
      });
    });
  },
);
