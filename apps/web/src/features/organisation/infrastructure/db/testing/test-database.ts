import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";

/** Dossier des migrations générées par drizzle-kit (`apps/web/drizzle`) : ce sont elles qu'on teste. */
export const MIGRATIONS_FOLDER = path.resolve(import.meta.dirname, "../../../../../../drizzle");

/** Tables à vider entre deux tests (enfants avant parents, sans dépendre des clés étrangères). */
export const TABLES = ["activity_entries", "tasks", "agents", "offices"] as const;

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
