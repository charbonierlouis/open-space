import {
  MAX_PENDING_TASK_MESSAGES,
  TASK_MESSAGE_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import { neutralizeLeadingSlash } from "./skill-trigger";

/** La connexion négociée connaît `task.message` : sinon la commande est inconnue. */
export function supportsTaskMessages(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= TASK_MESSAGE_PROTOCOL_VERSION;
}

/** Remplace l'arobase pour le moteur : même lecture pour l'agent, aucune mention reconnue. */
const SAFE_AT = "＠";
const SAFE_AT_NOTICE = `(Dans ce message, « ${SAFE_AT} » remplace l'arobase ordinaire.)`;

/**
 * Texte d'un message tel qu'il est donné à l'agent (#420). Le moteur joint de lui-même le fichier
 * d'une mention `@chemin`, sans outil, donc sans la garde ni le confinement (essai #419) : aucune
 * arobase ne lui parvient. Il ne commence pas non plus par `/` (commande du moteur).
 */
export function toAgentText(text: string): string {
  const safe = neutralizeLeadingSlash(text);
  return safe.includes("@") ? `${safe.replaceAll("@", SAFE_AT)}\n\n${SAFE_AT_NOTICE}` : safe;
}

/** Message transmis à la session et pas encore lu par l'agent (texte d'origine de l'utilisateur). */
export interface UnreadMessage {
  messageId: Id;
  text: string;
}

export type MessageAcceptance = "accepted" | "duplicate" | "too_many_pending";

/**
 * Messages reçus par une session : au plus `MAX_PENDING_TASK_MESSAGES` non lus, chacun transmis et lu
 * une seule fois (un renvoi après une coupure est reconnu).
 */
export class TaskMessageLedger {
  private readonly pending = new Map<Id, string>();
  private readonly read = new Set<Id>();

  accept(messageId: Id, text: string): MessageAcceptance {
    if (this.statusOf(messageId) !== undefined) return "duplicate";
    if (this.pending.size >= MAX_PENDING_TASK_MESSAGES) return "too_many_pending";
    this.pending.set(messageId, text);
    return "accepted";
  }

  /** Oublie un message que la session n'a finalement pas pu prendre. */
  withdraw(messageId: Id): void {
    this.pending.delete(messageId);
  }

  /** `false` si le message est inconnu ou déjà lu (rien à annoncer). */
  markRead(messageId: Id): boolean {
    if (!this.pending.delete(messageId)) return false;
    this.read.add(messageId);
    return true;
  }

  statusOf(messageId: Id): "sent" | "read" | undefined {
    if (this.pending.has(messageId)) return "sent";
    return this.read.has(messageId) ? "read" : undefined;
  }

  /** Messages non lus, dans l'ordre d'envoi. */
  unread(): UnreadMessage[] {
    return [...this.pending].map(([messageId, text]) => ({ messageId, text }));
  }
}
