import type { Id } from "@open-space/shared/domain";
import type {
  CompanyTransaction,
  CompanyUnitOfWork,
  OrganisationStore,
  OrganisationTransaction,
  OrganisationUnitOfWork,
} from "../../application/ports";
import type { Database } from "./database";
import {
  DrizzleActivityLogRepository,
  DrizzleAgentGroupRepository,
  DrizzleAgentLimitReader,
  DrizzleAgentRepository,
  DrizzleBreakRoomRepository,
  DrizzleCompanyRepository,
  DrizzleCompanyToolRepository,
  DrizzleConversationMessageRepository,
  DrizzleAgentConversationRepository,
  DrizzleConversationRepository,
  DrizzleCustomProfileRepository,
  DrizzleDeliverableRepository,
  DrizzleOfficeRepository,
  DrizzleRoutineRepository,
  DrizzleTaskRepository,
  DrizzleWorkflowRepository,
  DrizzleWorkflowRunRepository,
} from "./drizzle-repositories";

/**
 * Unité de travail Postgres d'UNE entreprise : une transaction interactive (`READ COMMITTED`) par
 * `run`, dont tous les dépôts filtrent et écrivent `company_id`. Une erreur levée l'annule ;
 * `getForUpdate` pose un verrou de ligne tenu jusqu'à la fin de la transaction.
 */
export class DrizzleOrganisationUnitOfWork implements OrganisationUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  run<T>(work: (tx: OrganisationTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        offices: new DrizzleOfficeRepository(tx, this.companyId),
        breakRooms: new DrizzleBreakRoomRepository(tx, this.companyId),
        agents: new DrizzleAgentRepository(tx, this.companyId),
        agentGroups: new DrizzleAgentGroupRepository(tx, this.companyId),
        customProfiles: new DrizzleCustomProfileRepository(tx, this.companyId),
        workflows: new DrizzleWorkflowRepository(tx, this.companyId),
        workflowRuns: new DrizzleWorkflowRunRepository(tx, this.companyId),
        routines: new DrizzleRoutineRepository(tx, this.companyId),
        tasks: new DrizzleTaskRepository(tx, this.companyId),
        activity: new DrizzleActivityLogRepository(tx, this.companyId),
        tools: new DrizzleCompanyToolRepository(tx, this.companyId),
        deliverables: new DrizzleDeliverableRepository(tx, this.companyId),
        conversations: new DrizzleConversationRepository(tx, this.companyId),
        conversationMessages: new DrizzleConversationMessageRepository(tx, this.companyId),
        agentConversations: new DrizzleAgentConversationRepository(tx, this.companyId),
        agentLimit: new DrizzleAgentLimitReader(tx, this.companyId),
      }),
    );
  }
}

/** Stockage Postgres cloisonné : une unité de travail par entreprise. */
export class DrizzleOrganisationStore implements OrganisationStore {
  constructor(private readonly db: Database) {}

  forCompany(companyId: Id): OrganisationUnitOfWork {
    return new DrizzleOrganisationUnitOfWork(this.db, companyId);
  }
}

/** Unité de travail des entreprises (résolution du compte, renommage). */
export class DrizzleCompanyUnitOfWork implements CompanyUnitOfWork {
  constructor(private readonly db: Database) {}

  run<T>(work: (tx: CompanyTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        companies: new DrizzleCompanyRepository(tx),
        // Même transaction : la fondation d'une entreprise écrit aussi son bureau du CEO et le CEO.
        inCompany: (companyId) => ({
          offices: new DrizzleOfficeRepository(tx, companyId),
          agents: new DrizzleAgentRepository(tx, companyId),
        }),
      }),
    );
  }
}
