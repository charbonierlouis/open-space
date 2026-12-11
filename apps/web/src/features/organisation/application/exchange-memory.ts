import type { Id } from "@open-space/shared/domain";

/**
 * Port : mémoire du navigateur (partagée entre ses onglets) des messages de l'utilisateur dont la
 * réponse a été abandonnée (« Arrêter ») ou a échoué. Ceux-là ne sont jamais renvoyés tout seuls à la
 * réouverture ni par un autre onglet : seul « Renvoyer » les repart. Un message simplement interrompu
 * (page rechargée, ordinateur non relié) n'y figure pas et reprend. Ne lève jamais.
 */
export interface ExchangeMemory {
  wasGivenUp(messageId: Id): boolean;
  giveUp(messageId: Id): void;
}
