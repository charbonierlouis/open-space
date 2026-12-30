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
  "agent_conversation_messages",
  "agent_conversations",
  "conversation_messages",
  "conversations",
  "activity_entries",
  "deliverables",
  "workflow_runs",
  "tasks",
  "routine_skips",
  "routines",
  "agent_group_members",
  "agent_groups",
  "agents",
  "custom_profiles",
  "workflows",
  "company_tools",
  "break_rooms",
  "offices",
  "companies",
  "rate_limit_windows",
] as const;

/** Entreprise des tests mono-entreprise (insérée par `resetTables`, FK de toutes les données). */
export const TEST_COMPANY_ID = "00000000-0000-4000-8000-0000000000c0";
export const TEST_COMPANY_A = "00000000-0000-4000-8000-0000000000ca";
export const TEST_COMPANY_B = "00000000-0000-4000-8000-0000000000cb";

/** Exécuteur SQL minimal (PGlite, `pg.Pool`) : `query(sql)`. */
interface SqlExecutor {
  query(sql: string): Promise<unknown>;
}

/** Insère une entreprise (propriétaire facultatif : sans lui, c'est l'entreprise héritée). */
export function insertCompany(
  executor: SqlExecutor,
  id: string,
  ownerUserId: string | null = `owner-${id}`,
): Promise<unknown> {
  const owner = ownerUserId === null ? "NULL" : `'${ownerUserId}'`;
  return executor.query(
    `INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at)
     VALUES ('${id}', 'Entreprise', ${owner}, false, now(), now())`,
  );
}

/** Vide toutes les tables puis recrée l'entreprise des tests mono-entreprise. */
export async function resetTables(executor: SqlExecutor): Promise<void> {
  await executor.query(`TRUNCATE ${TABLES.join(", ")}`);
  await insertCompany(executor, TEST_COMPANY_ID);
}

/** Postgres en WASM dans le process, schéma créé par les **vraies migrations**. */
export async function createPgliteDatabase() {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return {
    db,
    /** Vide les tables : chaque test repart d'une base vide. */
    async reset(): Promise<void> {
      await resetTables(client);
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
