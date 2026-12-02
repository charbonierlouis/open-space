// Point d'entrée de `pnpm db:seed` (exécuté par tsx) : racine de composition du CLI. Elle n'utilise
// pas `compose-organisation.ts` (`server-only` ne se charge pas hors de Next) et branche les
// mêmes adapters et cas d'usage que l'API.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { EnsureLegacyCompany } from "../src/features/organisation/application/ensure-legacy-company";
import { HireAgent } from "../src/features/organisation/application/hire-agent";
import { OpenOffice } from "../src/features/organisation/application/open-office";
import { SeedOrganisation } from "../src/features/organisation/application/seed-organisation";
import {
  DrizzleCompanyUnitOfWork,
  DrizzleOrganisationUnitOfWork,
} from "../src/features/organisation/infrastructure/db/drizzle-unit-of-work";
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
    const db = drizzle(pool);
    const ids = new CryptoIdGenerator();
    const clock = new SystemClock();
    // Les données de départ vont dans l'entreprise « héritée » (sans propriétaire) : le premier
    // compte qui se connecte en hérite (voir ResolveCompany).
    const legacy = await new EnsureLegacyCompany(
      new DrizzleCompanyUnitOfWork(db),
      ids,
      clock,
    ).execute();
    if (!legacy.ok) {
      console.error(`db:seed : échec (${legacy.error.code}) : ${legacy.error.message}`);
      return 1;
    }
    const legacyCompany = legacy.value.company;
    if (legacyCompany === null) {
      console.log(
        "db:seed : toutes les entreprises ont déjà un propriétaire, aucune entreprise héritée créée " +
          "et rien à semer (les nouveaux comptes démarrent avec une entreprise vide).",
      );
      return 0;
    }
    const uow = new DrizzleOrganisationUnitOfWork(db, legacyCompany.id);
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
