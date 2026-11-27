import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeOrganisationRepositoryContract } from "../../../../testing/organisation-repository-contract";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import {
  MIGRATIONS_FOLDER,
  createPgliteDatabase,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;

beforeAll(async () => {
  database = await createPgliteDatabase();
});

afterAll(async () => {
  removeTemporaryMigrationFolders();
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
        `INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-000000000001', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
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
        `INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-000000000001', 'B', 'b', 9, 0, 0, 'light_wood', now(), now())`,
      ),
    ).rejects.toThrow();
  });
});

const insertOffice = (
  slot: string,
  ambiance: string,
  id = "00000000-0000-4000-8000-000000000001",
) =>
  database.db.$client.query(
    `INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
     VALUES ('${id}', 'B', 'b', 3, ${slot}, '${ambiance}', now(), now())`,
  );

describe("schéma : emplacement et ambiance (filets SQL)", () => {
  it("refuse deux bureaux sur la même cellule (unicité slot_x, slot_y)", async () => {
    await database.reset();
    await insertOffice("2, 3", "garden");
    await expect(
      insertOffice("2, 3", "garden", "00000000-0000-4000-8000-000000000002"),
    ).rejects.toThrow(/offices_slot_unique/);
  });

  it.each(["51, 0", "0, -51"])("refuse une cellule hors de l'étage (%s)", async (slot) => {
    await database.reset();
    await expect(insertOffice(slot, "garden")).rejects.toThrow(/offices_slot_bounds_check/);
  });

  it("refuse une ambiance hors de la liste fermée", async () => {
    await database.reset();
    await expect(insertOffice("0, 0", "marbre")).rejects.toThrow(/offices_ambiance_check/);
  });
});

describe("migration 0001 : bureaux existants", () => {
  it("leur donne des emplacements contigus (0,0), (1,0), (2,0) par date de création, l'ambiance par défaut, sans perdre de données", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    // Base « avant » : seulement la migration initiale (sans emplacement ni ambiance).
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
    await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at) VALUES
        ('00000000-0000-4000-8000-00000000000c', 'Troisième', 'c', 5, '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z'),
        ('00000000-0000-4000-8000-00000000000a', 'Premier', 'a', 3, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
        ('00000000-0000-4000-8000-00000000000b', 'Deuxième', 'b', 4, '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z');
      INSERT INTO agents (id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('00000000-0000-4000-8000-0000000000a1', 'Ada', 'Dev', '', '{Read}', 'ask_always', '', '{"color":"#112233"}',
                '00000000-0000-4000-8000-00000000000a', now(), now());
    `);

    // Les migrations suivantes, avec le vrai dossier.
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const { rows } = await client.query<{
      name: string;
      working_directory: string;
      seats: number;
      slot_x: number;
      slot_y: number;
      ambiance: string;
    }>(
      "SELECT name, working_directory, seats, slot_x, slot_y, ambiance FROM offices ORDER BY slot_x",
    );
    expect(rows).toEqual([
      {
        name: "Premier",
        working_directory: "a",
        seats: 3,
        slot_x: 0,
        slot_y: 0,
        ambiance: "light_wood",
      },
      {
        name: "Deuxième",
        working_directory: "b",
        seats: 4,
        slot_x: 1,
        slot_y: 0,
        ambiance: "light_wood",
      },
      {
        name: "Troisième",
        working_directory: "c",
        seats: 5,
        slot_x: 2,
        slot_y: 0,
        ambiance: "light_wood",
      },
    ]);
    const agents = await client.query("SELECT count(*)::int AS n FROM agents");
    expect(agents.rows).toEqual([{ n: 1 }]);
    // Colonnes NOT NULL une fois remplies : plus d'insertion sans emplacement.
    await expect(
      client.query(
        `INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-0000000000dd', 'X', 'x', 3, now(), now())`,
      ),
    ).rejects.toThrow();
    await client.close();
  });

  it("lève une erreur claire au-delà de 2 601 bureaux, avant toute contrainte", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
    await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
      SELECT gen_random_uuid(), 'B' || n, 'b' || n, 3, now(), now() FROM generate_series(1, 2602) AS n;
    `);
    // drizzle enveloppe l'erreur Postgres : le message de la migration est dans `cause`.
    const failure = await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER }).catch(
      (error: Error & { cause?: Error }) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error & { cause?: Error }).cause?.message).toMatch(/2601.*2602|2602.*2601/);
    await client.close();
  });

  it("accepte exactement 2 601 bureaux (51 × 51, dans les bornes)", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
    await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
      SELECT gen_random_uuid(), 'B' || n, 'b' || n, 3, now(), now() FROM generate_series(1, 2601) AS n;
    `);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    expect((await client.query("SELECT count(*)::int AS n FROM offices")).rows).toEqual([
      { n: 2601 },
    ]);
    await client.close();
  });

  it("n'échoue pas sur une base sans bureau", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    expect((await client.query("SELECT count(*)::int AS n FROM offices")).rows).toEqual([{ n: 0 }]);
    await client.close();
  });
});

describe("migration 0002 : tentative d'une tâche (#56)", () => {
  const OFFICE = "00000000-0000-4000-8000-000000000001";
  const TASK = "00000000-0000-4000-8000-000000000002";

  it("ajoute les colonnes de la tentative, nulles pour les tâches existantes (rien n'est perdu)", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(2) });
    await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO tasks (id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TASK}', 'T', 'd', 'in_progress', '${OFFICE}', false, now(), now());
    `);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    const { rows } = await client.query<{
      title: string;
      status: string;
      attempt_id: string | null;
      attempt_claimed_at: string | null;
    }>("SELECT title, status, attempt_id, attempt_claimed_at FROM tasks");
    expect(rows).toEqual([
      { title: "T", status: "in_progress", attempt_id: null, attempt_claimed_at: null },
    ]);
    await client.close();
  });

  it("refuse une tentative à moitié renseignée (contrainte CHECK)", async () => {
    await database.reset();
    await database.db.$client.query(
      `INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
    );
    const insert = (attempt: string) =>
      database.db.$client.query(
        `INSERT INTO tasks (id, title, description, status, office_id, result_truncated, ${attempt.split("|")[0]}, created_at, updated_at)
         VALUES ('${TASK}', 'T', '', 'todo', '${OFFICE}', false, ${attempt.split("|")[1]}, now(), now())`,
      );
    await expect(insert(`attempt_id|'00000000-0000-4000-8000-0000000000aa'`)).rejects.toThrow(
      /tasks_attempt_check/,
    );
    await expect(insert(`attempt_claimed_at|now()`)).rejects.toThrow(/tasks_attempt_check/);
  });
});
