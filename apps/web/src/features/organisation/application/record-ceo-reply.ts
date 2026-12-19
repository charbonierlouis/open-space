import type { Id } from "@open-space/shared/domain";
import {
  LAPSED_PROPOSAL_TEXT,
  LAPSED_ROUTINE_PROPOSAL_TEXT,
  type Conversation,
  type ConversationMessage,
} from "../domain/conversation";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  createRoutineProposal,
  type RoutineProposal,
  type RoutineProposalDraft,
} from "../domain/routine-proposal";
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
  /** Une tâche (sans `kind`) ou une routine (`kind: "routine"`) : la forme du fil. */
  readonly proposal?: TaskProposalDraft | RoutineProposalDraftInput | null;
}

export type RoutineProposalDraftInput = RoutineProposalDraft & { readonly kind: "routine" };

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
 * éventuelle proposition (tâche ou routine). La proposition est validée contre l'entreprise (bureau,
 * agent du bureau, et pour une routine planning et fuseau) ; elle ne crée rien, la tâche ou la routine
 * n'existe qu'après `AcceptMessageProposal`.
 *
 * Une proposition devenue invalide pendant la réponse (≤ 120 s) ne fait jamais perdre la réponse, déjà
 * payée : le texte est enregistré sans elle. Si la réponse n'avait que la proposition, un texte fixe
 * est enregistré (`LAPSED_PROPOSAL_TEXT`, ou `LAPSED_ROUTINE_PROPOSAL_TEXT` pour une routine) plutôt qu'un message vide ou un refus. Idempotent par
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

      let proposal: TaskProposal | RoutineProposal | null = null;
      let dropped = false;
      const draft = input.proposal;
      if (draft) {
        const office = await tx.offices.get(draft.officeId);
        const agent = await tx.agents.get(draft.agentId);
        const checked =
          "kind" in draft
            ? createRoutineProposal(draft, office, agent)
            : createTaskProposal(draft, office, agent);
        if (checked.ok) proposal = checked.value;
        else dropped = true;
      }
      const lapsedText =
        draft && "kind" in draft ? LAPSED_ROUTINE_PROPOSAL_TEXT : LAPSED_PROPOSAL_TEXT;
      const textless = input.content.trim() === "";
      const recorded = await recordConversationMessage(tx, this.ids, this.clock, conversation, {
        author: "ceo",
        content: dropped && textless ? lapsedText : input.content,
        proposal,
        requestId: input.requestId,
      });
      if (!recorded.ok) return recorded;
      return ok({ ...recorded.value, proposalDropped: dropped && !textless });
    });
  }
}
