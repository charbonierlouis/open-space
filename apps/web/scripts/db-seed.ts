// Point d'entrée de `pnpm db:seed` (exécuté par tsx) : racine de composition du CLI. Elle n'utilise
// pas `compose-organisation.ts` (`server-only` ne se charge pas hors de Next) et branche les
// mêmes adapters et cas d'usage que l'API.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { HireAgent } from "../src/features/organisation/application/hire-agent";
import { OpenOffice } from "../src/features/organisation/application/open-office";
import { SeedOrganisation } from "../src/features/organisation/application/seed-organisation";
import { DrizzleOrganisationUnitOfWork } from "../src/features/organisation/infrastructure/db/drizzle-unit-of-work";
import { CryptoIdGenerator } from "../src/features/organisation/infrastructure/system/crypto-id-generator";
import { SystemClock } from "../src/features/organisation/infrastructure/system/system-clock";

async function main(): Promise<number> {
  // Connexion directe de préférence : un script court n'a pas besoin du pooler.
  const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("db:seed : définir DATABASE_URL (ou DATABASE_URL_UNPOOLED).");
    return 1;
  }
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool));
    const ids = new CryptoIdGenerator();
    const clock = new SystemClock();
    const seed = new SeedOrganisation(
      uow,
      new OpenOffice(uow, ids, clock),
      new HireAgent(uow, ids, clock),
    );
    const result = await seed.execute();
    if (!result.ok) {
      console.error(`db:seed : échec (${result.error.code}) : ${result.error.message}`);
      return 1;
    }
    console.log(
      result.value.seeded
        ? "db:seed : bureau « Open Space » et 3 agents créés."
        : "db:seed : un bureau existe déjà, rien à faire.",
    );
    return 0;
  } finally {
    await pool.end();
  }
}

void main().then((code) => {
  process.exitCode = code;
});
