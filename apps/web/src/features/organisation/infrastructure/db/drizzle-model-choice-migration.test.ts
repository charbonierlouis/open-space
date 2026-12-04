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

const profile = (id: string, speed: string) =>
  `INSERT INTO custom_profiles (id, company_id, name, job_title, instructions, capabilities, speed, color, created_at)
   VALUES ('${id}', '${TEST_COMPANY_ID}', 'Léa', 'Relectrice', 'x', '{read}', '${speed}', '#3b82f6', now())`;

describe("migration 0014 : le profil personnalisé choisit un modèle (#125)", () => {
  it("fast → haiku, balanced → sonnet, capable → opus ; les agents ne sont pas touchés", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    // Base « avant » : jusqu'à la migration 0013 comprise.
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(14) });
    await insertCompany(client, TEST_COMPANY_ID);
    await client.query(profile("00000000-0000-4000-8000-0000000000f1", "fast"));
    await client.query(profile("00000000-0000-4000-8000-0000000000f2", "balanced"));
    await client.query(profile("00000000-0000-4000-8000-0000000000f3", "capable"));
    await client.query(
      `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
       VALUES ('${TEST_COMPANY_ID}', '00000000-0000-4000-8000-0000000000a1', 'Ada', 'Dev', '', '{}', 'ask_always', 'claude-sonnet-4-5', '{"color":"#112233"}', NULL, now(), now())`,
    );

    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const { rows } = await client.query<{ id: string; model: string }>(
      "SELECT id, model FROM custom_profiles ORDER BY id",
    );
    expect(rows.map((row) => row.model)).toEqual(["haiku", "sonnet", "opus"]);
    expect((await client.query("SELECT model FROM agents")).rows).toEqual([
      { model: "claude-sonnet-4-5" },
    ]);
    await expect(
      client.query(profile("00000000-0000-4000-8000-0000000000f4", "fast")),
    ).rejects.toThrow();
    await client.close();
  });
});
