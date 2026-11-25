import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeOrganisationRepositoryContract } from "../../../../testing/organisation-repository-contract";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import { createPgliteDatabase } from "./testing/test-database";

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;

beforeAll(async () => {
  database = await createPgliteDatabase();
});

afterAll(async () => {
  await database.close();
});

/**
 * Même suite de contrat que le faux en mémoire, contre le vrai schéma (migrations de
 * `apps/web/drizzle`). PGlite est mono-connexion : il sérialise les transactions, donc le test de
 * concurrence de la suite passe sans prouver les verrous ; la preuve est dans
 * `drizzle-organisation.postgres.test.ts` (Postgres réel, opt-in).
 */
describeOrganisationRepositoryContract("Drizzle/PGlite", async () => {
  await database.reset();
  return new DrizzleOrganisationUnitOfWork(database.db);
});

describe("schéma (filets SQL)", () => {
  it("refuse un statut de tâche inconnu (contrainte CHECK)", async () => {
    await database.reset();
    await expect(
      database.db.$client.query(
        `INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-000000000001', 'B', 'b', 3, now(), now())`,
      ),
    ).resolves.toBeDefined();
    await expect(
      database.db.$client.query(
        `INSERT INTO tasks (id, title, description, status, office_id, result_truncated, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-000000000002', 'T', '', 'bizarre',
                 '00000000-0000-4000-8000-000000000001', false, now(), now())`,
      ),
    ).rejects.toThrow();
  });

  it("refuse un nombre de places hors bornes (contrainte CHECK)", async () => {
    await database.reset();
    await expect(
      database.db.$client.query(
        `INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-000000000001', 'B', 'b', 9, now(), now())`,
      ),
    ).rejects.toThrow();
  });
});
