import type { TaskUsage } from "@open-space/shared/domain";
import type { CeoRequest } from "../../domain/ceo/ceo-request";

/** Réponse brute du modèle (non fiable, à valider) et consommation de la session si connue. */
export interface CeoAnswer {
  raw: unknown;
  usage?: TaskUsage;
}

/**
 * Fait trancher le CEO : une session sans aucun outil qui répond en sortie structurée. Rejette en
 * cas d'erreur d'exécution ; `signal` arrête la session.
 */
export interface CeoDecider {
  decide(request: CeoRequest, signal: AbortSignal): Promise<CeoAnswer>;
}
