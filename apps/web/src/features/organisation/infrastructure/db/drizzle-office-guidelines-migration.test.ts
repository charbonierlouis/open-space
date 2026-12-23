import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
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
  "migration 0029 : consignes de bureau (#445)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    let client: PGlite;

    /** Écriture de l'ancien code, qui ne connaît pas la colonne (déploiement en cours). */
    const insertOffice = (id: string, x: number) =>
      client.query(
        `INSERT INTO offices (company_id, id, kind, name, working_directory, seats, slot_x, slot_y, ambiance, tool_access, created_at, updated_at)
         VALUES ($1, $2, 'standard', 'Bureau', 'p', 5, $3, 0, 'light_wood', '{"mode":"inherit"}', now(), now())`,
        [TEST_COMPANY_A, id, x],
      );
    const guidelines = async () =>
      (
        await client.query<{ guidelines: unknown }>(
          `SELECT guidelines FROM offices ORDER BY slot_x`,
        )
      ).rows;

    beforeEach(async () => {
      client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(29) });
      await insertCompany(client, TEST_COMPANY_A);
      await insertOffice("00000000-0000-4000-8000-0000000000f1", 0);
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    }, HEAVY_PGLITE_TIMEOUT_MS);

    afterEach(() => client.close());

    it("les bureaux existants, et ceux écrits par l'ancien code, n'ont aucune consigne", async () => {
      await insertOffice("00000000-0000-4000-8000-0000000000f2", 1);
      expect(await guidelines()).toEqual([{ guidelines: [] }, { guidelines: [] }]);
    });

    it("la colonne n'est jamais nulle", async () => {
      await expect(client.query(`UPDATE offices SET guidelines = NULL`)).rejects.toThrow();
    });
  },
);
