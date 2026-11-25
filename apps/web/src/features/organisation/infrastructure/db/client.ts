import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { Database } from "./database";

/** Conteneur d'instance : un objet local en production, `globalThis` en développement. */
type Holder = { organisationDatabase?: Database };

/**
 * Base paresseuse : le pool n'est créé (et `DATABASE_URL` lue) qu'au premier appel, jamais à
 * l'import, pour que `next build` n'ait besoin d'aucune variable. Pas de `server-only` ici : les
 * tests et le script de seed (tsx) importent ce module hors de Next.
 */
export function createLazyDatabase(
  env: Readonly<Record<string, string | undefined>>,
  holder: Holder,
): () => Database {
  return () => {
    if (!holder.organisationDatabase) {
      const connectionString = env.DATABASE_URL;
      if (!connectionString) {
        throw new Error("La variable d'environnement DATABASE_URL n'est pas définie.");
      }
      // Requêtes sans nom (pas d'instructions préparées) : compatibles PgBouncer (mode transaction).
      holder.organisationDatabase = drizzle(new Pool({ connectionString, max: 5 }));
    }
    return holder.organisationDatabase;
  };
}

/** Rechargement à chaud en développement : le pool survit au rechargement des modules. */
export const getDatabase = createLazyDatabase(
  process.env,
  process.env.NODE_ENV === "production" ? {} : (globalThis as Holder),
);
