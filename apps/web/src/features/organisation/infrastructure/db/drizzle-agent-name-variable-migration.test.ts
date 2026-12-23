import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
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
const OFFICES = {
  [TEST_COMPANY_A]: "00000000-0000-4000-8000-0000000000f1",
  [TEST_COMPANY_B]: "00000000-0000-4000-8000-0000000000f2",
};

const migrationSql = (): string => {
  const file = readdirSync(MIGRATIONS_FOLDER).find((name) => name.startsWith("0027_"));
  if (file === undefined) throw new Error("migration 0027 attendue");
  return readFileSync(path.join(MIGRATIONS_FOLDER, file), "utf8");
};

describe(
  "migration 0027 : {{nom}} dans les consignes des agents déjà recrutés (#272)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    let client: PGlite;
    let count: number;

    beforeEach(async () => {
      client = new PGlite();
      count = 0;
      await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(27) });
      for (const [company, office] of Object.entries(OFFICES)) {
        await insertCompany(client, company);
        await client.query(
          `INSERT INTO offices (company_id, id, kind, name, working_directory, seats, slot_x, slot_y, ambiance, tool_access, created_at, updated_at)
           VALUES ($1, $2, 'standard', 'Bureau', 'p', 5, 0, 0, 'light_wood', '{"mode":"inherit"}', now(), now())`,
          [company, office],
        );
      }
    }, HEAVY_PGLITE_TIMEOUT_MS);

    afterEach(() => client.close());

    const hire = async (
      name: string,
      prompt: string,
      company: keyof typeof OFFICES = TEST_COMPANY_A,
    ): Promise<string> => {
      count += 1;
      const id = `00000000-0000-4000-8000-${String(count).padStart(12, "0")}`;
      await client.query(
        `INSERT INTO agents (company_id, id, kind, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, tool_access, created_at, updated_at)
         VALUES ($1, $2, 'hired', $3, 'Rôle', $4, '{}', 'ask_always', '', '{"color":"#112233"}'::jsonb, $5, '{"mode":"inherit"}', '2026-01-01', '2026-01-02')`,
        [company, id, name, prompt, OFFICES[company]],
      );
      return id;
    };
    const run = () => migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    const promptOf = async (id: string): Promise<string | undefined> => {
      const { rows } = await client.query<{ system_prompt: string }>(
        `SELECT system_prompt FROM agents WHERE id = $1`,
        [id],
      );
      return rows[0]?.system_prompt;
    };

    it("remplace le nom de la première phrase, et lui seul, dans chaque entreprise", async () => {
      const basile = await hire(
        "Basile",
        "Tu es Basile, développeur.\n\nBasile signe. Tu es Basile, oui.",
      );
      const ines = await hire("Inès", "Tu es Inès, experte.", TEST_COMPANY_B);
      const short = await hire("Zoé", "Tu es Zoé,");
      await run();
      expect(await promptOf(basile)).toBe(
        "Tu es {{nom}}, développeur.\n\nBasile signe. Tu es Basile, oui.",
      );
      expect(await promptOf(ines)).toBe("Tu es {{nom}}, experte.");
      expect(await promptOf(short)).toBe("Tu es {{nom}},");
    });

    it("ne change aucune autre colonne, date de modification comprise", async () => {
      await hire("Basile", "Tu es Basile, dev.");
      const row = async () => (await client.query<object>(`SELECT * FROM agents`)).rows[0];
      const before = await row();
      await run();
      expect(await row()).toEqual({ ...before, system_prompt: "Tu es {{nom}}, dev." });
    });

    it("compare le nom littéralement, caractères spéciaux compris", async () => {
      const names = ["A.b", "50%", "_ana", "Max (dev)", "$1", "a\\b", "L'Oréal"];
      const ids = await Promise.all(names.map((name) => hire(name, `Tu es ${name}, dev.`)));
      const decoys = await Promise.all([
        hire("C.d", "Tu es Cxd, dev."),
        hire("%", "Tu es Paul, dev."),
        hire("_eo", "Tu es Leo, dev."),
      ]);
      await run();
      for (const id of ids) expect(await promptOf(id)).toBe("Tu es {{nom}}, dev.");
      expect(await Promise.all(decoys.map(promptOf))).toEqual([
        "Tu es Cxd, dev.",
        "Tu es Paul, dev.",
        "Tu es Leo, dev.",
      ]);
    });

    it("ne touche ni un agent renommé ou suffixé, ni un prompt réécrit", async () => {
      const untouched: [string, string][] = [
        ["Max", "Tu es Basile, développeur."],
        ["Rose (2)", "Tu es Rose, relectrice."],
        ["Ada", "Tu relis le code. Tu es Ada, relectrice."],
        ["Léa", "Tu es Léa et tu relis."],
        ["Ana", "Tu es Anaïs, dev."],
        ["Tom", " Tu es Tom, dev."],
        ["Eva", "tu es Eva, dev."],
        ["Vide", ""],
      ];
      const ids = await Promise.all(untouched.map(([name, prompt]) => hire(name, prompt)));
      await run();
      expect(await Promise.all(ids.map(promptOf))).toEqual(untouched.map(([, prompt]) => prompt));
    });

    it("ne touche pas le CEO", async () => {
      const ceo = await hire("Claude", "Tu es Claude, CEO.");
      await client.query(`UPDATE agents SET kind = 'ceo' WHERE id = $1`, [ceo]);
      await run();
      expect(await promptOf(ceo)).toBe("Tu es Claude, CEO.");
    });

    it("rejouée, ne change rien", async () => {
      await hire("Basile", "Tu es Basile, développeur.");
      await hire("{{nom}}", "Tu es {{nom}}, dev.");
      await hire("Max", "Tu es Hugo, lead.");
      await run();
      const rows = async () => (await client.query(`SELECT * FROM agents ORDER BY id`)).rows;
      const after = await rows();
      await run();
      await client.exec(migrationSql());
      expect(await rows()).toEqual(after);
    });
  },
);
