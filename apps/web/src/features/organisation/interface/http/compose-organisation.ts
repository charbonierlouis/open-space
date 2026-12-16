import "server-only";
import type { RateLimiter } from "../../application/rate-limiter";
import type {
  Clock,
  CompanyTransaction,
  CompanyUnitOfWork,
  OrganisationStore,
  OrganisationTransaction,
} from "../../application/ports";
import type { CurrentUserProvider } from "../../application/current-user";
import {
  ClerkCurrentUserProvider,
  NoSessionCurrentUserProvider,
  StaticCurrentUserProvider,
} from "../../infrastructure/auth/current-user-providers";
import { getDatabase } from "../../infrastructure/db/client";
import {
  DrizzleCompanyUnitOfWork,
  DrizzleOrganisationUnitOfWork,
} from "../../infrastructure/db/drizzle-unit-of-work";
import { DrizzleRateLimiter } from "../../infrastructure/db/drizzle-rate-limiter";
import { CryptoIdGenerator } from "../../infrastructure/system/crypto-id-generator";
import { OfficialMcpRegistry } from "../../infrastructure/official-mcp-registry";
import { SystemClock } from "../../infrastructure/system/system-clock";
import {
  chooseCurrentUserSource,
  guardOptionsFor,
  mayClaimLegacyCompany,
} from "./current-user-source";
import { sensitiveEnvValues } from "./redact";
import { createOrganisationHttpDeps, type OrganisationHttpDeps } from "./deps";

/**
 * Racine de composition serveur du contexte Organisation : branche les adapters (Postgres via
 * Drizzle, identité Clerk, UUID, horloge système) sur les cas d'usage. `server-only` : l'importer
 * depuis un composant client casse le build. Création paresseuse : ni le pool ni `DATABASE_URL` ni
 * Clerk ne sont touchés avant la première requête (`next build` n'a besoin d'aucune variable).
 */
let deps: OrganisationHttpDeps | undefined;

export function getOrganisationDeps(): OrganisationHttpDeps {
  const clock = new SystemClock();
  deps ??= createOrganisationHttpDeps(
    {
      store: lazyStore(),
      companies: lazyCompanies(),
      currentUser: createCurrentUserProvider(process.env),
      ids: new CryptoIdGenerator(),
      clock,
      rateLimiter: lazyRateLimiter(clock),
      registry: new OfficialMcpRegistry({
        fetch: (url, init) => fetch(url, init),
        now: () => clock.now(),
      }),
    },
    // Sans Clerk (fail-closed) : API réservée au poste local, désactivée sur Vercel. Avec Clerk,
    // l'authentification protège les données : hôtes non locaux et Vercel sont admis (#76).
    guardOptionsFor(process.env),
    // L'utilisateur de développement ne capte pas les données existantes (réservées au premier compte Clerk).
    { mayClaimLegacy: mayClaimLegacyCompany(process.env) },
    { secrets: sensitiveEnvValues(process.env) },
  );
  return deps;
}

/**
 * Source d'identité selon l'environnement (voir `chooseCurrentUserSource`) : Clerk si
 * `CLERK_SECRET_KEY` est définie ; utilisateur fixe `OPEN_SPACE_DEV_USER_ID` en développement ;
 * sinon personne (401). Clerk est chargé à la première requête, jamais à l'import.
 */
export function createCurrentUserProvider(
  env: Readonly<Record<string, string | undefined>>,
): CurrentUserProvider {
  switch (chooseCurrentUserSource(env)) {
    case "clerk":
      return new ClerkCurrentUserProvider(async () => {
        const { auth } = await import("@clerk/nextjs/server");
        return auth();
      });
    case "dev-user":
      return new StaticCurrentUserProvider(env.OPEN_SPACE_DEV_USER_ID as string);
    case "none":
      return new NoSessionCurrentUserProvider();
  }
}

/** Limiteur dont la base n'est ouverte qu'à la première requête (le pool n'est pas touché à l'import). */
function lazyRateLimiter(clock: Clock): RateLimiter {
  return { hit: (key, rule) => new DrizzleRateLimiter(getDatabase(), clock).hit(key, rule) };
}

/** Stockage dont la base n'est ouverte qu'à la première transaction. */
function lazyStore(): OrganisationStore {
  return {
    forCompany: (companyId) => ({
      run: <T>(work: (tx: OrganisationTransaction) => Promise<T>) =>
        new DrizzleOrganisationUnitOfWork(getDatabase(), companyId).run(work),
    }),
  };
}

function lazyCompanies(): CompanyUnitOfWork {
  return {
    run: <T>(work: (tx: CompanyTransaction) => Promise<T>) =>
      new DrizzleCompanyUnitOfWork(getDatabase()).run(work),
  };
}
