import "server-only";
import type { OrganisationTransaction, OrganisationUnitOfWork } from "../../application/ports";
import { getDatabase } from "../../infrastructure/db/client";
import { DrizzleOrganisationUnitOfWork } from "../../infrastructure/db/drizzle-unit-of-work";
import { CryptoIdGenerator } from "../../infrastructure/system/crypto-id-generator";
import { SystemClock } from "../../infrastructure/system/system-clock";
import { createOrganisationHttpDeps, type OrganisationHttpDeps } from "./deps";

/**
 * Racine de composition serveur du contexte Organisation : branche les adapters (Postgres via
 * Drizzle, UUID, horloge système) sur les cas d'usage. `server-only` : l'importer depuis un
 * composant client casse le build. Création paresseuse : ni le pool ni `DATABASE_URL` ne sont
 * touchés avant la première requête (`next build` n'a besoin d'aucune variable).
 */
let deps: OrganisationHttpDeps | undefined;

export function getOrganisationDeps(): OrganisationHttpDeps {
  deps ??= createOrganisationHttpDeps(
    {
      uow: lazyUnitOfWork(),
      ids: new CryptoIdGenerator(),
      clock: new SystemClock(),
    },
    // Fail-closed : tout déploiement Vercel désactive l'API tant qu'il n'y a pas d'authentification (#6).
    { vercel: process.env.VERCEL !== undefined },
  );
  return deps;
}

/** Unité de travail dont la base n'est ouverte qu'à la première transaction. */
function lazyUnitOfWork(): OrganisationUnitOfWork {
  return {
    run: <T>(work: (tx: OrganisationTransaction) => Promise<T>) =>
      new DrizzleOrganisationUnitOfWork(getDatabase()).run(work),
  };
}
