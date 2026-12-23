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

describe(
  "migration 0030 : nombre maximal d'agents (#409)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    let client: PGlite;
    const setLimit = (value: string) =>
      client.query(`UPDATE companies SET max_concurrent_agents = ${value}`);

    beforeEach(async () => {
      client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(30) });
      await insertCompany(client, TEST_COMPANY_A);
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    }, HEAVY_PGLITE_TIMEOUT_MS);

    afterEach(() => client.close());

    it("les entreprises existantes, et celles écrites par l'ancien code, ont une limite de 3", async () => {
      await insertCompany(client, TEST_COMPANY_B);
      const { rows } = await client.query("SELECT max_concurrent_agents FROM companies");
      expect(rows).toEqual([{ max_concurrent_agents: 3 }, { max_concurrent_agents: 3 }]);
    });

    it("la base accepte 1 et 10, refuse 0, 11 et l'absence de valeur", async () => {
      await setLimit("1");
      await setLimit("10");
      for (const value of ["0", "11", "NULL"]) await expect(setLimit(value)).rejects.toThrow();
    });
  },
);
