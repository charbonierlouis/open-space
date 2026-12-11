import type { Id } from "@open-space/shared/domain";
import { acceptMessageProposal, type ConversationMessage } from "../domain/conversation";
import { conflict, notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import { createTaskIn } from "./create-task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/** « Modifier » avant de créer : ce que l'utilisateur corrige dans la carte de la proposition. */
export interface ProposalOverrides {
  readonly title?: string;
  readonly description?: string;
  readonly officeId?: Id;
  readonly agentId?: Id | null;
}

export interface AcceptedProposal {
  readonly message: ConversationMessage;
  /** La tâche créée ; `null` si elle a été supprimée depuis (réponse à une acceptation déjà faite). */
  readonly task: Task | null;
}

/**
 * Cas d'usage : « Créer la tâche ». La création passe par la brique de `CreateTask` (mêmes règles,
 * mêmes entrées du journal), dans la MÊME transaction que la décision de la proposition, qui garde
 * l'identifiant de la tâche. Idempotent : le message est verrouillé (`getForUpdate`), donc deux clics
 * (ou deux onglets) simultanés ne créent qu'une tâche ; le second reçoit la tâche du premier. Si la
 * création est refusée (agent congédié depuis…), rien n'est écrit et la proposition reste en attente.
 */
export class AcceptTaskProposal {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    readonly messageId: Id;
    readonly overrides?: ProposalOverrides;
  }): Promise<Result<AcceptedProposal, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const message = await tx.conversationMessages.getForUpdate(input.messageId);
      if (!message?.proposal) return notFound("Proposition introuvable.");
      const { task: proposal, decision } = message.proposal;
      if (decision.status === "accepted") {
        return ok({ message, task: await tx.tasks.get(decision.taskId) });
      }
      if (decision.status === "declined") {
        return conflict("proposal_decided", "Cette proposition a été refusée.");
      }
      const overrides = input.overrides ?? {};
      const created = await createTaskIn(tx, this.ids, this.clock, {
        title: overrides.title ?? proposal.title,
        description: overrides.description ?? proposal.description ?? "",
        officeId: overrides.officeId ?? proposal.officeId,
        agentId: overrides.agentId === undefined ? proposal.agentId : overrides.agentId,
      });
      if (!created.ok) return created;
      const accepted = acceptMessageProposal(message, created.value.id, this.clock.now());
      if (!accepted.ok) return accepted;
      await tx.conversationMessages.save(accepted.value);
      return ok({ message: accepted.value, task: created.value });
    });
  }
}
