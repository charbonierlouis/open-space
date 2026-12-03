import { defineConfig } from "drizzle-kit";
import { migrationUrl } from "./src/features/organisation/infrastructure/db/migration-url";

// drizzle-kit ne charge pas `.env.local` (contrairement à `next dev` et à `db:seed`) : on le charge
// ici, puis `.env`, avec Node (sans dépendance). Une variable déjà définie dans le terminal reste
// prioritaire : `process.loadEnvFile` n'écrase pas l'environnement existant.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Fichier absent : rien à charger.
  }
}

/**
 * drizzle-kit : `db:generate` produit le SQL versionné dans `./drizzle` ; `db:migrate` l'applique
 * sur la connexion **directe** (non poolée), ou sur `DATABASE_URL` à défaut. Jamais de
 * `drizzle-kit push`.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/features/organisation/infrastructure/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: migrationUrl(process.env) },
});
