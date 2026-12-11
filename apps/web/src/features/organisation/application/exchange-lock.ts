import type { Id } from "@open-space/shared/domain";

/**
 * Port : verrou entre les onglets du même navigateur. Un message de l'utilisateur resté sans réponse
 * (rechargement, ordinateur non relié) n'est repris que par UN onglet : sinon chaque onglet ouvert le
 * renverrait au CEO et les crédits seraient dépensés plusieurs fois.
 */
export interface ExchangeLock {
  /**
   * Tente de prendre le verrou de la conversation. `null` : un autre onglet le tient ; sinon la
   * fonction qui le rend (sans effet si elle est appelée deux fois).
   */
  tryAcquire(conversationId: Id): Promise<(() => void) | null>;
}
