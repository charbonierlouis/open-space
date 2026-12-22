import type { Id } from "@open-space/shared/domain";
import {
  LAPSED_PROPOSAL_TEXT,
  LAPSED_RECRUITMENT_PROPOSAL_TEXT,
  LAPSED_ROUTINE_PROPOSAL_TEXT,
  type Conversation,
  type ConversationMessage,
} from "../domain/conversation";
import { notFound, type OrganisationError } from "../domain/errors";
import {
  createRecruitmentProposal,
  type RecruitmentProposalDraft,
} from "../domain/recruitment-proposal";
import { ok, type Result } from "../domain/result";
import { createRoutineProposal, type RoutineProposalDraft } from "../domain/routine-proposal";
import {
  createTaskProposal,
  type ProposalContent,
  type TaskProposalDraft,
} from "../domain/task-proposal";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordConversationMessage } from "./record-conversation-message";

export interface CeoReplyInput {
  /** La conversation à laquelle le CEO répond : si l'utilisateur en a ouvert une autre, la réponse est refusée. */
  readonly conversationId: Id;
  /** La demande (`ceo.message`) dont c'est la réponse : un second envoi du même `requestId` ne crée rien. */
  readonly requestId: string;
  readonly content: string;
  /** Une tâche (sans `kind`), une routine ou un recrutement (`kind`) : la forme du fil. */
  readonly proposal?: ProposalDraftInput | null;
}

export type RoutineProposalDraftInput = RoutineProposalDraft & { readonly kind: "routine" };
export type RecruitmentProposalDraftInput = RecruitmentProposalDraft & {
  readonly kind: "recruitment";
};
type ProposalDraftInput =
  TaskProposalDraft | RoutineProposalDraftInput | RecruitmentProposalDraftInput;

/** Valide la proposition contre l'entreprise telle qu'elle est maintenant. */
async function checkProposal(
  tx: OrganisationTransaction,
  draft: ProposalDraftInput,
): Promise<Result<ProposalContent, OrganisationError>> {
  const office = await tx.offices.get(draft.officeId);
  if ("kind" in draft && draft.kind === "recruitment") {
    return createRecruitmentProposal(draft, office, await tx.agents.list());
  }
  const agent = await tx.agents.get(draft.agentId);
  return "kind" in draft
    ? createRoutineProposal(draft, office, agent)
    : createTaskProposal(draft, office, agent);
}

function lapsedTextOf(draft: ProposalDraftInput): string {
  if (!("kind" in draft)) return LAPSED_PROPOSAL_TEXT;
  return draft.kind === "routine" ? LAPSED_ROUTINE_PROPOSAL_TEXT : LAPSED_RECRUITMENT_PROPOSAL_TEXT;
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
 * éventuelle proposition (tâche, routine ou recrutement). La proposition est validée contre
 * l'entreprise (`checkProposal`) ; elle ne crée rien, la tâche, la routine ou l'agent n'existe qu'après `AcceptMessageProposal`.
 *
 * Une proposition devenue invalide pendant la réponse (≤ 120 s) ne fait jamais perdre la réponse, déjà
 * payée : le texte est enregistré sans elle. Si la réponse n'avait que la proposition, un texte fixe
 * est enregistré (`lapsedTextOf`) plutôt qu'un message vide ou un refus. Idempotent par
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

      const draft = input.proposal;
      const checked = draft ? await checkProposal(tx, draft) : null;
      const proposal = checked?.ok ? checked.value : null;
      const dropped = checked !== null && !checked.ok;
      const textless = input.content.trim() === "";
      const recorded = await recordConversationMessage(tx, this.ids, this.clock, conversation, {
        author: "ceo",
        content: draft && dropped && textless ? lapsedTextOf(draft) : input.content,
        proposal,
        requestId: input.requestId,
      });
      if (!recorded.ok) return recorded;
      return ok({ ...recorded.value, proposalDropped: dropped && !textless });
    });
  }
}
