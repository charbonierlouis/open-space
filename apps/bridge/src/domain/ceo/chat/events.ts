import type {
  CeoChatFailureReason,
  CeoTaskProposal,
  Id,
  TaskUsage,
} from "@open-space/shared/domain";

// Événements de la discussion avec le CEO (#126). Adressés à l'émetteur seul : ils ne passent
// jamais par le publisher de diffusion (`DomainEventPublisher`), ni par le pool ou le snapshot.

/** Morceau de la réponse, déjà neutralisé. */
export interface CeoChatDelta {
  kind: "CeoChatDelta";
  requestId: Id;
  seq: number;
  text: string;
}

/** Proposition de tâche, déjà validée contre le contexte. */
export interface CeoChatProposed {
  kind: "CeoChatProposed";
  requestId: Id;
  proposal: CeoTaskProposal;
}

/** Fin de la réponse : le message complet fait foi. */
export interface CeoChatDone {
  kind: "CeoChatDone";
  requestId: Id;
  text: string;
  truncated: boolean;
  proposal?: CeoTaskProposal;
  usage?: TaskUsage;
}

/** Fin sans réponse (refus avant démarrage ou échec de la session). */
export interface CeoChatFailed {
  kind: "CeoChatFailed";
  requestId: Id;
  reason: CeoChatFailureReason;
  /** Texte du bridge, jamais la réponse brute du modèle. */
  message: string;
}

export type CeoChatEvent = CeoChatDelta | CeoChatProposed | CeoChatDone | CeoChatFailed;
