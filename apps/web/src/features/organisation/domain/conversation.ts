import {
  MAX_CEO_CHAT_MESSAGE_LENGTH,
  MAX_CEO_REPLY_LENGTH,
  type Id,
} from "@open-space/shared/domain";
import type { Creation, Timestamps } from "./entity";
import { conflict, invalid, notFound, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import {
  pendingMessageProposal,
  type MessageProposal,
  type ProposalContent,
} from "./task-proposal";

// Discussion avec le CEO (#126). Une entreprise a au plus UNE conversation ouverte ; « Nouvelle
// conversation » la termine (elle est conservée) et en ouvre une vide. Les messages sont numérotés
// (`seq`) dans l'ordre d'écriture : la numérotation, la pagination, le résumé et le « lu » s'appuient
// dessus, jamais sur l'horloge (deux messages peuvent partager la même milliseconde).

/**
 * Bornes du contenu : celles du protocole (`ceo.message` et `ceo.done`), jamais davantage. Un message
 * accepté ici mais refusé par le bridge (`invalid_request`) resterait sans réponse.
 */
export const MAX_USER_MESSAGE_LENGTH = MAX_CEO_CHAT_MESSAGE_LENGTH;
export const MAX_CEO_MESSAGE_LENGTH = MAX_CEO_REPLY_LENGTH;

export type MessageAuthor = "user" | "ceo";

export interface Conversation extends Timestamps {
  readonly id: Id;
  /** Instant où la conversation a été terminée (« Nouvelle conversation ») ; `null` : ouverte. */
  readonly endedAt: number | null;
  /** Numéro du dernier message (0 : aucun). Sert à numéroter le suivant sous le verrou de la ligne. */
  readonly lastSeq: number;
  /** Dernier message vu par l'utilisateur : les réponses du CEO au-delà sont « non lues ». */
  readonly lastReadSeq: number;
  /** Résumé déterministe des plus anciens messages (voir `conversation-context.ts`). */
  readonly summary: string;
  /** Dernier message couvert par `summary` (0 : aucun). */
  readonly summarizedThrough: number;
}

export interface ConversationMessage {
  readonly id: Id;
  readonly conversationId: Id;
  readonly seq: number;
  readonly author: MessageAuthor;
  readonly content: string;
  /** Proposition (tâche, routine ou recrutement) du CEO ; seul un message du CEO en porte une. */
  readonly proposal: MessageProposal | null;
  /**
   * Identifiant de la demande au CEO dont ce message est la réponse (réponses du CEO seulement) : il
   * rend l'enregistrement idempotent, un second envoi du même `requestId` renvoie ce message.
   */
  readonly requestId?: string;
  readonly createdAt: number;
}

export interface MessageInput {
  readonly author: MessageAuthor;
  readonly content: string;
  readonly proposal?: ProposalContent | null;
  /** Demande à laquelle répond le message du CEO (voir `ConversationMessage.requestId`). */
  readonly requestId?: string;
}

/** Texte enregistré quand la réponse du CEO ne portait que sa proposition et que celle-ci n'est plus valable. */
export const LAPSED_PROPOSAL_TEXT = "Ma proposition de tâche n'est plus valable.";
export const LAPSED_ROUTINE_PROPOSAL_TEXT = "Ma proposition de routine n'est plus valable.";
export const LAPSED_RECRUITMENT_PROPOSAL_TEXT = "Ma proposition de recrutement n'est plus valable.";

export const isConversationOpen = (conversation: Pick<Conversation, "endedAt">): boolean =>
  conversation.endedAt === null;

/** Conversation vide et ouverte. */
export function startConversation({ id, now }: Creation): Conversation {
  return {
    id,
    createdAt: now,
    updatedAt: now,
    endedAt: null,
    lastSeq: 0,
    lastReadSeq: 0,
    summary: "",
    summarizedThrough: 0,
  };
}

/** Termine la conversation : elle reste lisible mais n'accepte plus de message. */
export function endConversation(conversation: Conversation, now: number): Conversation {
  return { ...conversation, endedAt: now, updatedAt: now };
}

/**
 * Ajoute un message à la fin : numéro suivant, contenu rogné et borné selon l'auteur, proposition en
 * attente (réservée au CEO). Refusé dans une conversation terminée.
 */
export function appendMessage(
  conversation: Conversation,
  { id, now }: Creation,
  input: MessageInput,
): Result<{ conversation: Conversation; message: ConversationMessage }, OrganisationError> {
  if (!isConversationOpen(conversation)) {
    return conflict("conversation_closed", "Cette conversation est terminée.");
  }
  const max = input.author === "user" ? MAX_USER_MESSAGE_LENGTH : MAX_CEO_MESSAGE_LENGTH;
  const content = input.content.trim();
  if (input.proposal && input.author !== "ceo") {
    return invalid("proposal", "Seul le CEO fait des propositions.");
  }
  // Le CEO peut ne répondre que par une carte de proposition (le protocole l'autorise) : seul ce cas
  // admet un texte vide.
  const min = input.author === "ceo" && input.proposal ? 0 : 1;
  if (content.length < min || content.length > max) {
    return invalid("content", `Le message doit contenir de ${min} à ${max} caractères.`);
  }
  const seq = conversation.lastSeq + 1;
  return ok({
    conversation: { ...conversation, lastSeq: seq, updatedAt: now },
    message: {
      id,
      conversationId: conversation.id,
      seq,
      author: input.author,
      content,
      proposal: input.proposal ? pendingMessageProposal(input.proposal) : null,
      ...(input.requestId !== undefined && { requestId: input.requestId }),
      createdAt: now,
    },
  });
}

/** Avance le repère « lu » jusqu'à `upToSeq` : jamais en arrière, jamais au-delà du dernier message. */
export function markConversationRead(
  conversation: Conversation,
  upToSeq: number,
  now: number,
): Conversation {
  const lastReadSeq = Math.min(conversation.lastSeq, Math.max(conversation.lastReadSeq, upToSeq));
  return lastReadSeq === conversation.lastReadSeq
    ? conversation
    : { ...conversation, lastReadSeq, updatedAt: now };
}

function pendingProposal(message: ConversationMessage): Result<MessageProposal, OrganisationError> {
  if (!message.proposal) return notFound("Ce message ne contient aucune proposition.");
  if (message.proposal.decision.status !== "pending") {
    return conflict("proposal_decided", "Cette proposition a déjà été tranchée.");
  }
  return ok(message.proposal);
}

/** La proposition de tâche ou de routine devient acceptée ; `createdId` est ce qui en a été créé. */
export function acceptMessageProposal(
  message: ConversationMessage,
  createdId: Id,
  now: number,
): Result<ConversationMessage, OrganisationError> {
  const pending = pendingProposal(message);
  if (!pending.ok) return pending;
  if ("recruitment" in pending.value) {
    return invalid("proposal", "Un recrutement s'accepte avec l'agent recruté.");
  }
  const proposal: MessageProposal =
    "routine" in pending.value
      ? {
          routine: pending.value.routine,
          decision: { status: "accepted", routineId: createdId, at: now },
        }
      : { task: pending.value.task, decision: { status: "accepted", taskId: createdId, at: now } };
  return ok({ ...message, proposal });
}

/** La proposition de recrutement devient acceptée ; elle garde le nom final de l'agent. */
export function acceptRecruitmentProposal(
  message: ConversationMessage,
  agent: { readonly id: Id; readonly name: string },
  now: number,
): Result<ConversationMessage, OrganisationError> {
  const pending = pendingProposal(message);
  if (!pending.ok) return pending;
  if (!("recruitment" in pending.value)) {
    return invalid("proposal", "Cette proposition n'est pas un recrutement.");
  }
  const { recruitment } = pending.value;
  return ok({
    ...message,
    proposal: {
      recruitment,
      decision: { status: "accepted", agentId: agent.id, agentName: agent.name, at: now },
    },
  });
}

/** La proposition devient refusée : ni tâche, ni routine, ni agent n'existera. */
export function declineMessageProposal(
  message: ConversationMessage,
  now: number,
): Result<ConversationMessage, OrganisationError> {
  const pending = pendingProposal(message);
  if (!pending.ok) return pending;
  const decision = { status: "declined", at: now } as const;
  return ok({ ...message, proposal: { ...pending.value, decision } });
}
