import type { Id } from "@open-space/shared/domain";
import type {
  Clock,
  IdGenerator,
  OrganisationStore,
} from "@/features/organisation/application/ports";
import { createCompany } from "@/features/organisation/domain/company";
import { createOrganisationHttpDeps, type OrganisationHttpDeps } from "../deps";
import { FakeClock } from "@/testing/fake-clock";
import { FakeCurrentUserProvider } from "@/testing/fake-current-user";
import { InMemoryCompanyUnitOfWork } from "@/testing/in-memory-companies";
import { InMemoryOrganisationStore } from "@/testing/in-memory-organisation";
import { InMemoryRateLimiter } from "@/testing/in-memory-rate-limiter";
import type { RateLimiter } from "../../../application/rate-limiter";
import { SequentialIdGenerator } from "@/testing/sequential-id-generator";

/** Utilisateur connecté par défaut dans le monde HTTP de test. */
export const DEFAULT_TEST_USER = "user-test";

/**
 * Monde de test de l'interface HTTP : faux en mémoire (stockage cloisonné, entreprises) et port
 * d'identité pilotable. Les entreprises des utilisateurs sont pré-enregistrées (`uowFor`) pour ne
 * consommer aucun identifiant du générateur fourni.
 */
export function createHttpWorld(
  options: {
    ids?: IdGenerator;
    clock?: Clock;
    vercel?: boolean;
    /** Remplace le stockage (injection de pannes). */
    store?: OrganisationStore;
    /** Remplace le limiteur de débit (par défaut : faux en mémoire sur l'horloge du monde). */
    rateLimiter?: RateLimiter;
  } = {},
) {
  const memory = new InMemoryOrganisationStore();
  const companies = new InMemoryCompanyUnitOfWork();
  const currentUser = new FakeCurrentUserProvider(DEFAULT_TEST_USER);
  const clock = options.clock ?? new FakeClock(1_000);
  const deps: OrganisationHttpDeps = createOrganisationHttpDeps(
    {
      store: options.store ?? memory,
      companies,
      currentUser,
      ids: options.ids ?? new SequentialIdGenerator("http"),
      clock,
      rateLimiter: options.rateLimiter ?? new InMemoryRateLimiter(clock),
    },
    { vercel: options.vercel ?? false },
    { mayClaimLegacy: true },
  );
  const companyIds = new Map<string, Id>();
  return {
    deps,
    memory,
    companies,
    currentUser,
    /** Identifiant de l'entreprise d'un utilisateur (créée à la demande, sans toucher aux ids). */
    companyIdOf(userId: string): Id {
      let id = companyIds.get(userId);
      if (id === undefined) {
        id = `company-of-${userId}`;
        const created = createCompany({ id, now: 1 }, { ownerUserId: userId });
        if (!created.ok) throw new Error(created.error.message);
        companies.put(created.value);
        companyIds.set(userId, id);
      }
      return id;
    },
    /** Unité de travail de l'entreprise d'un utilisateur : semis et assertions directs. */
    uowFor(userId: string = DEFAULT_TEST_USER) {
      return memory.forCompany(this.companyIdOf(userId));
    },
  };
}

export type HttpWorld = ReturnType<typeof createHttpWorld>;
