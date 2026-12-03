import type { CeoDecision, CeoFailureReason, Id, TaskUsage } from "@open-space/shared/domain";

// Événements de domaine du contexte « Organisation » (décision du CEO, #88). Ils ne concernent
// aucune session d'agent : ils ne passent ni par le pool ni par le snapshot.

/** La session du CEO a démarré pour cette demande. */
export interface CeoThinking {
  kind: "CeoThinking";
  requestId: Id;
  taskId: Id;
}

/** Décision du CEO, déjà validée. */
export interface CeoDecided {
  kind: "CeoDecided";
  requestId: Id;
  taskId: Id;
  decision: CeoDecision;
  usage?: TaskUsage;
}

/** Fin sans décision (refus avant démarrage ou échec de la session). */
export interface CeoFailed {
  kind: "CeoFailed";
  requestId: Id;
  taskId: Id;
  reason: CeoFailureReason;
  /** Texte du bridge, jamais la réponse brute du modèle. */
  message: string;
}

export type CeoEvent = CeoThinking | CeoDecided | CeoFailed;
