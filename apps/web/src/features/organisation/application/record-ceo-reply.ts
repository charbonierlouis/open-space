import type { Id } from "@open-space/shared/domain";
import type { Conversation, ConversationMessage } from "../domain/conversation";
import { notFound, type OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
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
  readonly content: string;
  readonly proposal?: TaskProposalDraft | null;
}

/**
 * Cas d'usage : enregistrer la réponse du CEO (texte final, reçu du bridge par le navigateur) et son
 * éventuelle proposition de tâche. La proposition est validée contre l'entreprise (bureau, agent du
 * bureau) ; elle ne crée rien, la tâche n'existe qu'après `AcceptTaskProposal`.
 */
export class RecordCeoReply {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(
    input: CeoReplyInput,
  ): Promise<
    Result<{ conversation: Conversation; message: ConversationMessage }, OrganisationError>
  > {
    return this.uow.run(async (tx) => {
      const conversation = await tx.conversations.getForUpdate(input.conversationId);
      if (!conversation) return notFound("Conversation introuvable.");
      let proposal: TaskProposal | null = null;
      if (input.proposal) {
        const checked = createTaskProposal(
          input.proposal,
          await tx.offices.get(input.proposal.officeId),
          await tx.agents.get(input.proposal.agentId),
        );
        if (!checked.ok) return checked;
        proposal = checked.value;
      }
      return recordConversationMessage(tx, this.ids, this.clock, conversation, {
        author: "ceo",
        content: input.content,
        proposal,
      });
    });
  }
}
