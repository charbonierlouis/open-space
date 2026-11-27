import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Dossier des migrations générées par drizzle-kit (`apps/web/drizzle`) : ce sont elles qu'on teste. */
export const MIGRATIONS_FOLDER = path.resolve(import.meta.dirname, "../../../../../../drizzle");

/** Tables à vider entre deux tests (enfants avant parents, sans dépendre des clés étrangères). */
export const TABLES = [
  "activity_entries",
  "tasks",
  "agents",
  "custom_profiles",
  "offices",
] as const;

/** Postgres en WASM dans le process, schéma créé par les **vraies migrations**. */
export async function createPgliteDatabase() {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return {
    db,
    /** Vide les tables : chaque test repart d'une base vide. */
    async reset(): Promise<void> {
      await client.exec(`TRUNCATE ${TABLES.join(", ")}`);
    },
    close: () => client.close(),
  };
}

const temporaryFolders: string[] = [];

/** Supprime les dossiers créés par `migrationsFolderUpTo` (à appeler en fin de fichier de test). */
export function removeTemporaryMigrationFolders(): void {
  for (const folder of temporaryFolders.splice(0))
    fs.rmSync(folder, { recursive: true, force: true });
}

/**
 * Copie les `count` premières migrations dans un dossier temporaire (SQL + journal tronqué) : permet
 * de jouer une base « avant » une migration, d'y insérer des données, puis d'appliquer les
 * migrations suivantes avec le vrai dossier (test de migration des données existantes).
 */
export function migrationsFolderUpTo(count: number): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "open-space-migrations-"));
  temporaryFolders.push(folder);
  fs.mkdirSync(path.join(folder, "meta"));
  const journalPath = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: { tag: string }[];
  };
  journal.entries = journal.entries.slice(0, count);
  fs.writeFileSync(path.join(folder, "meta", "_journal.json"), JSON.stringify(journal));
  for (const { tag } of journal.entries) {
    fs.copyFileSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`), path.join(folder, `${tag}.sql`));
  }
  return folder;
}
