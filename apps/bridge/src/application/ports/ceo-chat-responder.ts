import type { TaskUsage } from "@open-space/shared/domain";
import type { CeoChatRequest } from "../../domain/ceo/chat/ceo-chat-request";

/** Fin normale d'une session : la consommation, si le SDK l'a fournie. */
export interface CeoChatOutcome {
  usage?: TaskUsage;
  /** La session a atteint son nombre de tours maximum : le texte déjà produit est rendu coupé. */
  truncated?: boolean;
}

/** Réponse du cas d'usage à `propose_task` : acceptée, ou refusée au modèle avec une raison. */
export type CeoProposalVerdict = { accepted: true } | { accepted: false; message: string };

/** Ce que la session du CEO rapporte au cas d'usage au fil de la réponse. */
export interface CeoChatHooks {
  /** Texte brut du modèle (à neutraliser, découper et borner par le cas d'usage). */
  onText(text: string): void;
  /** Proposition brute rendue par l'outil interne `propose_task` ; le cas d'usage la valide. */
  proposeTask(raw: unknown): CeoProposalVerdict;
  /** Proposition de routine brute rendue par `propose_routine` ; même case « une proposition par réponse ». */
  proposeRoutine(raw: unknown): CeoProposalVerdict;
  /** Proposition de recrutement brute rendue par `propose_recruitment` ; même case. */
  proposeRecruitment(raw: unknown): CeoProposalVerdict;
}

/** La session s'est arrêtée parce que la limite d'utilisation de Claude est atteinte (#15). */
export class CeoChatUsageLimitError extends Error {
  constructor() {
    super("limite d'utilisation de Claude atteinte");
    this.name = "CeoChatUsageLimitError";
  }
}

/**
 * Fait répondre le CEO : une session Claude sans aucun outil du SDK, avec les seuls outils internes
 * de lecture du contexte et `propose_task` et, en protocole 30, `propose_routine`, en protocole 31, `propose_recruitment`. Rejette en cas d'erreur d'exécution
 * (`CeoChatUsageLimitError` pour la limite d'utilisation) ; `signal` arrête la session.
 */
export interface CeoChatResponder {
  respond(
    request: CeoChatRequest,
    hooks: CeoChatHooks,
    signal: AbortSignal,
  ): Promise<CeoChatOutcome>;
}
