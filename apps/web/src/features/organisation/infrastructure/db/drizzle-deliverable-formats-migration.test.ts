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

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const OFFICE = "00000000-0000-4000-8000-000000000001";
const TASK = "00000000-0000-4000-8000-000000000003";

describe("migration 0017 : formats avancés des livrables (#153)", () => {
  const insert = (index: number, path: string, kind: string) =>
    `INSERT INTO deliverables (id, company_id, task_id, office_id, working_directory, path, kind, title, bytes, origin, created_at)
      VALUES ('00000000-0000-4000-8000-0000000002${String(index).padStart(2, "0")}', '${TEST_COMPANY_ID}', '${TASK}', '${OFFICE}', 'studio', '${path}', '${kind}', 'T', 1, 'created', now())`;

  async function before() {
    const client = new PGlite();
    const db = drizzle(client);
    // Base « avant » : jusqu'à la migration 0016 comprise (17 migrations).
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(17) });
    await insertCompany(client, TEST_COMPANY_ID);
    await client.exec(`
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
      INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'T', '', 'review', '${OFFICE}', false, now(), now());
    `);
    return { client, db };
  }

  it(
    "reclasse les livrables « other » selon leur extension, sans toucher aux autres",
    { timeout: HEAVY_PGLITE_TIMEOUT_MS },
    async () => {
      const { client, db } = await before();
      const rows: [string, string][] = [
        ["rapport.docx", "other"],
        ["docs/Budget.XLSX", "other"],
        ["pitch.pptx", "other"],
        ["analyse.ipynb", "other"],
        ["son.mp3", "other"],
        ["voix.wav", "other"],
        ["demo.mp4", "other"],
        ["demo.webm", "other"],
        ["archive.zip", "other"],
        [".docx", "other"],
        ["notes.md", "markdown"],
      ];
      for (const [index, [path, kind]] of rows.entries()) {
        await client.exec(insert(index + 1, path, kind));
      }

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const result = await client.query<{ path: string; kind: string }>(
        "SELECT path, kind FROM deliverables ORDER BY path",
      );
      expect(Object.fromEntries(result.rows.map((row) => [row.path, row.kind]))).toEqual({
        ".docx": "other",
        "analyse.ipynb": "notebook",
        "archive.zip": "other",
        "demo.mp4": "video",
        "demo.webm": "video",
        "docs/Budget.XLSX": "spreadsheet",
        "notes.md": "markdown",
        "pitch.pptx": "presentation",
        "rapport.docx": "document",
        "son.mp3": "audio",
        "voix.wav": "audio",
      });
      await client.close();
    },
  );

  it(
    "la contrainte accepte les nouveaux types et refuse toujours les inconnus",
    { timeout: HEAVY_PGLITE_TIMEOUT_MS },
    async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const kinds = ["document", "spreadsheet", "presentation", "notebook", "audio", "video"];
      for (const [index, kind] of kinds.entries()) {
        await client.exec(insert(index + 1, `f${index}.bin`, kind));
      }
      await expect(client.exec(insert(50, "x.exe", "exe"))).rejects.toThrow();
      await client.close();
    },
  );
});
