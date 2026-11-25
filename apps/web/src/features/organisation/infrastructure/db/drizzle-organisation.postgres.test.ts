import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe } from "vitest";
import { describeOrganisationRepositoryContract } from "../../../../testing/organisation-repository-contract";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import { MIGRATIONS_FOLDER, TABLES } from "./testing/test-database";

/**
 * Test d'intégration **opt-in** contre un vrai Postgres : seul moyen de prouver les verrous
 * `SELECT … FOR UPDATE` (PGlite sérialise les transactions). Ignoré sans `TEST_DATABASE_URL` (donc
 * en CI). La base doit être jetable : toutes les tables sont **vidées** à chaque test, et le nom de
 * la base doit contenir « test ».
 */
const url = process.env.TEST_DATABASE_URL;
if (url && !/test/i.test(new URL(url).pathname)) {
  throw new Error(
    "TEST_DATABASE_URL doit désigner une base jetable dont le nom contient « test ».",
  );
}

describe.skipIf(!url)("Drizzle/Postgres réel (opt-in : TEST_DATABASE_URL)", () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 5 });
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
  });

  afterAll(async () => {
    await pool.end();
  });

  describeOrganisationRepositoryContract("Drizzle/Postgres réel", async () => {
    await pool.query(`TRUNCATE ${TABLES.join(", ")}`);
    return new DrizzleOrganisationUnitOfWork(drizzle(pool));
  });
});
