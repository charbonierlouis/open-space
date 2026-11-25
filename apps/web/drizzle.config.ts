import { defineConfig } from "drizzle-kit";

/**
 * drizzle-kit : `db:generate` produit le SQL versionné dans `./drizzle` ; `db:migrate` l'applique
 * sur la connexion **directe** (non poolée). Jamais de `drizzle-kit push`.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/features/organisation/infrastructure/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? "" },
});
