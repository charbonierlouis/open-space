import type { ConversationMessage } from "./conversation";
import { proposalSummary, recruitmentRecall, type MessageProposal } from "./task-proposal";

// Fenêtre de contexte envoyée au CEO à chaque message (#126) : les N derniers messages en clair plus
// un résumé des plus anciens, pour borner la consommation de crédits.
//
// Le résumé est DÉTERMINISTE, sans appel au modèle : une ligne tronquée par message. Choix assumé :
// aucun crédit consommé ni délai ajouté pour résumer, aucune donnée de plus envoyée au modèle, et un
// comportement entièrement testable. Il perd les nuances d'un résumé rédigé ; comme les propositions
// et leur sort y figurent, le CEO sait ce qui a déjà été décidé. Le résumé est calculé à l'écriture et
// stocké avec la conversation : le lire ne coûte rien.

/** Messages gardés en clair : 10, soit 5 échanges (question et réponse). */
export const CONTEXT_WINDOW_MESSAGES = 10;
/** Longueur maximale du résumé (une dizaine de messages résumés ; au-delà, les plus anciens tombent). */
export const MAX_SUMMARY_LENGTH = 2_000;
/** Longueur d'un message dans le résumé avant l'ellipse. */
export const SUMMARY_EXCERPT_LENGTH = 200;

const TRUNCATED_PREFIX = "[…]\n";

/** Ce que le résumé et la fenêtre lisent d'un message, du CEO comme d'un agent (#403). */
export interface ContextMessage {
  readonly seq: number;
  readonly author: keyof typeof AUTHOR_LABEL;
  readonly content: string;
  readonly proposal?: MessageProposal | null;
}

/** Ce que le résumé lit et écrit d'une conversation. */
export interface SummarizedConversation {
  readonly summary: string;
  readonly summarizedThrough: number;
  readonly updatedAt: number;
}

export interface ContextWindow<M extends ContextMessage = ConversationMessage> {
  /** Résumé des messages sortis de la fenêtre ; `null` s'il n'y en a pas. */
  readonly summary: string | null;
  /** Du plus ancien au plus récent, au plus `CONTEXT_WINDOW_MESSAGES`. */
  readonly messages: readonly M[];
}

/**
 * Fenêtre à envoyer au CEO. `unsummarized` : les messages que le résumé ne couvre pas (numéro d'ordre
 * croissant) ; seuls les N derniers sont gardés, même si le résumé avait du retard.
 */
export function buildContextWindow<M extends ContextMessage>(
  conversation: Pick<SummarizedConversation, "summary">,
  unsummarized: readonly M[],
): ContextWindow<M> {
  return {
    summary: conversation.summary === "" ? null : conversation.summary,
    messages: unsummarized.slice(-CONTEXT_WINDOW_MESSAGES),
  };
}

/**
 * Fait passer dans le résumé les messages qui dépassent la fenêtre : appelée après chaque écriture
 * avec les messages non résumés. Sans dépassement, la conversation est rendue telle quelle.
 */
export function compactConversation<C extends SummarizedConversation>(
  conversation: C,
  unsummarized: readonly ContextMessage[],
  now: number,
): C {
  const overflow = unsummarized.length - CONTEXT_WINDOW_MESSAGES;
  if (overflow <= 0) return conversation;
  const folded = unsummarized.slice(0, overflow);
  return {
    ...conversation,
    summary: summariseMessages(conversation.summary, folded),
    summarizedThrough: folded[folded.length - 1]!.seq,
    updatedAt: now,
  };
}

const AUTHOR_LABEL = { user: "Utilisateur", ceo: "CEO", agent: "Agent" } as const;
const DECISION_LABEL = {
  pending: "en attente",
  accepted: "acceptée",
  declined: "refusée",
} as const;

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > SUMMARY_EXCERPT_LENGTH ? `${flat.slice(0, SUMMARY_EXCERPT_LENGTH)}…` : flat;
}

function recall(proposal: MessageProposal): string {
  if ("recruitment" in proposal) return recruitmentRecall(proposal);
  const { kind, title } = proposalSummary(proposal);
  return `[${kind === "routine" ? "routine" : "tâche"} proposée « ${excerpt(title)} » : ${DECISION_LABEL[proposal.decision.status]}]`;
}

function line(message: ContextMessage): string {
  const proposal = message.proposal ? ` ${recall(message.proposal)}` : "";
  return `${AUTHOR_LABEL[message.author]} : ${excerpt(message.content)}${proposal}`;
}

/**
 * Ajoute une ligne par message au résumé existant. Au-delà de `MAX_SUMMARY_LENGTH`, les plus anciennes
 * lignes (entières) tombent et le résumé commence par « […] ».
 */
export function summariseMessages(previous: string, messages: readonly ContextMessage[]): string {
  const lines = [
    ...(previous === "" ? [] : previous.replace(TRUNCATED_PREFIX, "").split("\n")),
    ...messages.map(line),
  ];
  const whole = lines.join("\n");
  if (whole.length <= MAX_SUMMARY_LENGTH) return whole;
  const kept: string[] = [];
  let length = TRUNCATED_PREFIX.length;
  for (const next of [...lines].reverse()) {
    const cost = next.length + (kept.length > 0 ? 1 : 0);
    if (length + cost > MAX_SUMMARY_LENGTH) break;
    kept.unshift(next);
    length += cost;
  }
  return `${TRUNCATED_PREFIX}${kept.join("\n")}`;
}
