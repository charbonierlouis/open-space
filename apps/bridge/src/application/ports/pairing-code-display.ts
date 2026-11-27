import type { IssuedPairingCode } from "../../domain/connection/pairing-desk";

/**
 * Affichage du code d'appairage à l'utilisateur du bridge (terminal). Distinct de
 * `DomainEventPublisher` : le code ne part jamais vers une connexion ni vers le journal d'événements.
 */
export interface PairingCodeDisplay {
  /** Montre le nouveau code et son expiration. */
  show(code: IssuedPairingCode): void;
  /** Annonce qu'aucun code n'est accepté avant `until` (instant, ms depuis l'epoch). */
  showLocked(until: number): void;
}
