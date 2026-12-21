import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import { RECRUITMENT_CATALOGUE } from "../../domain/recruitment-catalogue";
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
const OFFICE_A = "00000000-0000-4000-8000-0000000000f1";
const OFFICE_B = "00000000-0000-4000-8000-0000000000f2";

const office = (company: string, id: string) =>
  `INSERT INTO offices (company_id, id, kind, name, working_directory, seats, slot_x, slot_y, ambiance, tool_access, created_at, updated_at)
   VALUES ('${company}', '${id}', 'standard', 'Bureau', 'p', 5, 0, 0, 'light_wood', '{"mode":"inherit"}', now(), now())`;

const agent = (
  company: string,
  id: string,
  officeId: string,
  name: string,
  role: string,
  createdAt: string,
) =>
  `INSERT INTO agents (company_id, id, kind, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, tool_access, created_at, updated_at)
   VALUES ('${company}', '${id}', 'hired', '${name}', '${role}', '', '{}', 'ask_always', '', '{"color":"#112233"}'::jsonb, '${officeId}', '{"mode":"inherit"}', '${createdAt}', now())`;

const A1 = "00000000-0000-4000-8000-0000000000a1";
const A2 = "00000000-0000-4000-8000-0000000000a2";
const A3 = "00000000-0000-4000-8000-0000000000a3";
const A4 = "00000000-0000-4000-8000-0000000000a4";
const designerRole = RECRUITMENT_CATALOGUE.find((p) => p.id === "ux-ui-designer")!.draft.role;

describe(
  "migration 0025 : profil d'origine de l'agent (#299)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("« Designer » et « Designer (2) » restent, un seul est rattaché (le plus ancien)", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(25) });
      await insertCompany(client, TEST_COMPANY_A);
      await insertCompany(client, TEST_COMPANY_B);
      await client.query(office(TEST_COMPANY_A, OFFICE_A));
      await client.query(office(TEST_COMPANY_B, OFFICE_B));
      // Inséré dans le désordre : l'ancienneté vient de created_at, pas de l'ordre d'insertion.
      await client.query(
        agent(TEST_COMPANY_A, A2, OFFICE_A, "Designer (2)", designerRole, "2026-02-01"),
      );
      await client.query(
        agent(TEST_COMPANY_A, A1, OFFICE_A, "Designer", designerRole, "2026-01-01"),
      );
      await client.query(
        agent(
          TEST_COMPANY_A,
          A3,
          OFFICE_A,
          "Sur mesure",
          "Rôle inconnu du catalogue",
          "2026-01-15",
        ),
      );
      await client.query(
        agent(TEST_COMPANY_B, A4, OFFICE_B, "Designer", designerRole, "2026-03-01"),
      );

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const rows = await client.query<{ name: string; profile_id: string | null }>(
        `SELECT name, profile_id FROM agents ORDER BY company_id, created_at`,
      );
      expect(rows.rows).toEqual([
        { name: "Designer", profile_id: "ux-ui-designer" },
        { name: "Sur mesure", profile_id: null },
        { name: "Designer (2)", profile_id: null },
        { name: "Designer", profile_id: "ux-ui-designer" },
      ]);
      await client.close();
    });

    it("l'index unique partiel refuse un second agent du même profil, par entreprise seulement", async () => {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_A);
      await insertCompany(client, TEST_COMPANY_B);
      await client.query(office(TEST_COMPANY_A, OFFICE_A));
      await client.query(office(TEST_COMPANY_B, OFFICE_B));
      const hired = (company: string, id: string, officeId: string, profile: string | null) =>
        client.query(
          agent(company, id, officeId, "N", "R", "2026-01-01")
            .replace("office_id, tool_access", "office_id, profile_id, tool_access")
            .replace(
              `'${officeId}', '{"mode"`,
              `'${officeId}', ${profile === null ? "NULL" : `'${profile}'`}, '{"mode"`,
            ),
        );
      await hired(TEST_COMPANY_A, A1, OFFICE_A, "reviewer");
      await expect(hired(TEST_COMPANY_A, A2, OFFICE_A, "reviewer")).rejects.toThrow(
        /agents_company_profile_unique/,
      );
      await hired(TEST_COMPANY_B, A3, OFFICE_B, "reviewer");
      // Sans profil : autant d'agents que l'on veut.
      await hired(TEST_COMPANY_A, A4, OFFICE_A, null);
      await hired(TEST_COMPANY_A, "00000000-0000-4000-8000-0000000000a5", OFFICE_A, null);
      await client.close();
    });
  },
);
