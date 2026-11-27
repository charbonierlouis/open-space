import type { OrganisationTransaction, OrganisationUnitOfWork } from "../../application/ports";
import type { Database } from "./database";
import {
  DrizzleActivityLogRepository,
  DrizzleAgentRepository,
  DrizzleCustomProfileRepository,
  DrizzleOfficeRepository,
  DrizzleTaskRepository,
} from "./drizzle-repositories";

/**
 * Unité de travail Postgres : une transaction interactive (`READ COMMITTED`) par `run`. Une erreur
 * levée l'annule ; `getForUpdate` pose un verrou de ligne tenu jusqu'à la fin de la transaction.
 */
export class DrizzleOrganisationUnitOfWork implements OrganisationUnitOfWork {
  constructor(private readonly db: Database) {}

  run<T>(work: (tx: OrganisationTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        offices: new DrizzleOfficeRepository(tx),
        agents: new DrizzleAgentRepository(tx),
        customProfiles: new DrizzleCustomProfileRepository(tx),
        tasks: new DrizzleTaskRepository(tx),
        activity: new DrizzleActivityLogRepository(tx),
      }),
    );
  }
}
