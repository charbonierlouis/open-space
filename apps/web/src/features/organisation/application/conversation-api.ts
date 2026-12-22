import type { CeoProposal, Id } from "@open-space/shared/domain";
import type { ConversationMessage } from "../domain/conversation";
import type { Result } from "../domain/result";
import type { TaskView } from "../domain/task";
import type { CompanyApiFailure } from "./company-api";

/** Même refus que les autres API locales : pas de session, indisponible, ou refus affichable. */
export type ConversationApiFailure = CompanyApiFailure;

/** Une page de l'historique : messages du plus ancien au plus récent. */
export interface HistoryPage {
  /** `null` : l'entreprise n'a encore aucune conversation. */
  readonly conversationId: Id | null;
  readonly messages: readonly ConversationMessage[];
  /** Numéro à passer en `before` pour la page précédente ; `null` : début de l'historique. */
  readonly nextBefore: number | null;
  /** Réponses du CEO pas encore vues (badge). */
  readonly unreadCount: number;
}

/** Ce qu'on envoie au CEO : le résumé des plus anciens messages et les derniers, du plus ancien au plus récent. */
export interface ConversationWindow {
  readonly conversationId: Id;
  readonly summary: string | null;
  readonly messages: readonly ConversationMessage[];
}

/** Réponse finale du CEO à enregistrer ; la proposition ne crée rien. */
export interface ReplyDraft {
  readonly conversationId: Id;
  /** La demande dont c'est la réponse : l'enregistrement est idempotent par `requestId`. */
  readonly requestId: string;
  readonly content: string;
  readonly proposal: CeoProposal | null;
}

/** « Modifier » avant de créer la tâche : seuls les champs changés. */
export interface ProposalCorrections {
  readonly title?: string;
  readonly description?: string;
  readonly officeId?: Id;
  readonly agentId?: Id;
}

/** Port sortant : `/api/conversation` vu du navigateur (#126). */
export interface ConversationApi {
  history(query?: {
    before?: number;
    limit?: number;
  }): Promise<Result<HistoryPage, ConversationApiFailure>>;
  context(): Promise<Result<ConversationWindow, ConversationApiFailure>>;
  /** Enregistre le message de l'utilisateur (même hors connexion à l'ordinateur). */
  send(
    content: string,
  ): Promise<Result<{ conversationId: Id; message: ConversationMessage }, ConversationApiFailure>>;
  /**
   * Refus `conversation_closed` : l'utilisateur a ouvert une nouvelle conversation, ignorer la réponse.
   * `proposalDropped` : la proposition n'était plus valable, le texte est enregistré sans elle.
   */
  recordReply(
    draft: ReplyDraft,
  ): Promise<
    Result<{ message: ConversationMessage; proposalDropped: boolean }, ConversationApiFailure>
  >;
  startNew(): Promise<Result<{ conversationId: Id }, ConversationApiFailure>>;
  markRead(upToSeq?: number): Promise<Result<{ unreadCount: number }, ConversationApiFailure>>;
  /**
   * Crée la tâche ou la routine, ou recrute l'agent (idempotent). `task` vaut `null` pour une routine
   * ou un recrutement : leur sort est dans le message. Refus : agent congédié (422), proposition déjà
   * refusée ou bureau plein (409).
   */
  accept(
    messageId: Id,
    corrections?: ProposalCorrections,
  ): Promise<
    Result<{ message: ConversationMessage; task: TaskView | null }, ConversationApiFailure>
  >;
  decline(messageId: Id): Promise<Result<ConversationMessage, ConversationApiFailure>>;
}
