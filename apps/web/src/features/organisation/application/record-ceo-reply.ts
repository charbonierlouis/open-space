import type { Id } from "@open-space/shared/domain";
import {
  LAPSED_PROPOSAL_TEXT,
  type Conversation,
  type ConversationMessage,
} from "../domain/conversation";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  createTaskProposal,
  type TaskProposal,
  type TaskProposalDraft,
} from "../domain/task-proposal";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordConversationMessage } from "./record-conversation-message";

export interface CeoReplyInput {
  /** La conversation à laquelle le CEO répond : si l'utilisateur en a ouvert une autre, la réponse est refusée. */
  readonly conversationId: Id;
  /** La demande (`ceo.message`) dont c'est la réponse : un second envoi du même `requestId` ne crée rien. */
  readonly requestId: string;
  readonly content: string;
  readonly proposal?: TaskProposalDraft | null;
}

export interface CeoReplyRecorded {
  readonly conversation: Conversation;
  readonly message: ConversationMessage;
  /**
   * La proposition n'est plus valable (agent congédié, changé de bureau pendant la réponse) et a été
   * retirée d'une réponse qui garde son texte : l'onglet le signale. Faux quand la réponse n'avait que
   * la proposition (le texte fixe enregistré le dit déjà).
   */
  readonly proposalDropped: boolean;
}

/**
 * Cas d'usage : enregistrer la réponse du CEO (texte final, reçu du bridge par le navigateur) et son
 * éventuelle proposition de tâche. La proposition est validée contre l'entreprise (bureau, agent du
 * bureau) ; elle ne crée rien, la tâche n'existe qu'après `AcceptTaskProposal`.
 *
 * Une proposition devenue invalide pendant la réponse (≤ 120 s) ne fait jamais perdre la réponse, déjà
 * payée : le texte est enregistré sans elle. Si la réponse n'avait que la proposition, un texte fixe
 * est enregistré (`LAPSED_PROPOSAL_TEXT`) plutôt qu'un message vide ou un refus. Idempotent par
 * `requestId` : un renvoi (réseau incertain, second onglet) rend le message déjà enregistré.
 */
export class RecordCeoReply {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: CeoReplyInput): Promise<Result<CeoReplyRecorded, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const conversation = await tx.conversations.getForUpdate(input.conversationId);
      if (!conversation) return notFound("Conversation introuvable.");
      const known = await tx.conversationMessages.findByRequestId(conversation.id, input.requestId);
      if (known) return ok({ conversation, message: known, proposalDropped: false });

      let proposal: TaskProposal | null = null;
      let dropped = false;
      if (input.proposal) {
        const checked = createTaskProposal(
          input.proposal,
          await tx.offices.get(input.proposal.officeId),
          await tx.agents.get(input.proposal.agentId),
        );
        if (checked.ok) proposal = checked.value;
        else dropped = true;
      }
      const textless = input.content.trim() === "";
      const recorded = await recordConversationMessage(tx, this.ids, this.clock, conversation, {
        author: "ceo",
        content: dropped && textless ? LAPSED_PROPOSAL_TEXT : input.content,
        proposal,
        requestId: input.requestId,
      });
      if (!recorded.ok) return recorded;
      return ok({ ...recorded.value, proposalDropped: dropped && !textless });
    });
  }
}
