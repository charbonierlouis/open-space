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

// Rejouer les migrations dans PGlite est lent sur un poste chargé (comme les autres tests de migration).
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const OFFICE = "00000000-0000-4000-8000-000000000001";
const TASK = "00000000-0000-4000-8000-000000000003";

describe("migration 0015 : livrables (#124)", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  it("ajoute la table sans toucher aux données existantes", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    // Base « avant » : jusqu'à la migration 0014 comprise (15 migrations).
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(15) });
    await insertCompany(client, TEST_COMPANY_ID);
    await client.exec(`
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const offices = await client.query<{ name: string }>("SELECT name FROM offices");
    expect(offices.rows).toEqual([{ name: "Studio" }]);
    expect((await client.query("SELECT * FROM deliverables")).rows).toEqual([]);
    await client.close();
  });

  describe("table deliverables", () => {
    async function migrated() {
      const client = new PGlite();
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      await insertCompany(client, TEST_COMPANY_ID);
      await insertCompany(client, TEST_COMPANY_A);
      await client.exec(`
        INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
          VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
        INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
          VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'T', '', 'review', '${OFFICE}', false, now(), now());
      `);
      return client;
    }
    let counter = 0;
    const insert = (
      override: {
        company?: string;
        kind?: string;
        origin?: string;
        bytes?: number;
        path?: string;
      } = {},
    ) => {
      counter += 1;
      const {
        company = TEST_COMPANY_ID,
        kind = "markdown",
        origin = "created",
        bytes = 1,
      } = override;
      const { path = "a.md" } = override;
      return `INSERT INTO deliverables (id, company_id, task_id, office_id, working_directory, path, kind, title, bytes, origin, created_at)
        VALUES ('00000000-0000-4000-8000-0000000001${String(counter).padStart(2, "0")}', '${company}', '${TASK}', '${OFFICE}', 'studio', '${path}', '${kind}', 'T', ${bytes}, '${origin}', now())`;
    };

    it("un chemin n'est livrable qu'une fois par tâche", async () => {
      const client = await migrated();
      await client.exec(insert());
      await expect(client.exec(insert())).rejects.toThrow();
      await client.exec(insert({ path: "b.md" }));
      await client.close();
    });

    it("refuse un type, une origine ou une taille invalide (filets SQL)", async () => {
      const client = await migrated();
      await expect(client.exec(insert({ kind: "exe" }))).rejects.toThrow();
      await expect(client.exec(insert({ origin: "modified" }))).rejects.toThrow();
      await expect(client.exec(insert({ bytes: -1 }))).rejects.toThrow();
      await client.close();
    });

    it("la tâche doit être de la même entreprise (clé étrangère composite, #123)", async () => {
      const client = await migrated();
      await expect(client.exec(insert({ company: TEST_COMPANY_A }))).rejects.toThrow();
      await client.close();
    });

    it("supprimer la tâche supprime ses livrables", async () => {
      const client = await migrated();
      await client.exec(insert());
      await client.exec(`DELETE FROM tasks WHERE id = '${TASK}'`);
      expect((await client.query("SELECT * FROM deliverables")).rows).toEqual([]);
      await client.close();
    });

    it("ne stocke que des métadonnées : aucune colonne de contenu", async () => {
      const client = await migrated();
      const columns = await client.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'deliverables' ORDER BY column_name",
      );
      expect(columns.rows.map((row) => row.column_name)).toEqual([
        "agent_id",
        "bytes",
        "company_id",
        "created_at",
        "id",
        "kind",
        "office_id",
        "origin",
        "path",
        "task_id",
        "title",
        "working_directory",
      ]);
      await client.close();
    });
  });
});
