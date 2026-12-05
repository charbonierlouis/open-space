import type { IssuedPairingCode, PairingDesk } from "../domain/connection/pairing-desk";
import type { Clock } from "./ports/clock";
import type { PairingSecrets } from "./ports/pairing-secrets";

export interface IssueLinkCodeDeps {
  desk: PairingDesk;
  secrets: PairingSecrets;
  clock: Clock;
}

/**
 * Émet un code de lien à la demande de la coque de bureau (#80). Le code n'est ni affiché ni
 * journalisé et aucune minuterie n'est programmée (l'expiration est contrôlée à l'échange) : il
 * n'est rendu qu'à l'appelant. Refusé pendant un verrouillage.
 */
export class IssueLinkCode {
  constructor(private readonly deps: IssueLinkCodeDeps) {}

  execute(): IssuedPairingCode | { lockedUntil: number } {
    const { desk, secrets, clock } = this.deps;
    return desk.issueLinkCode(secrets.generatePairingCode(), clock.now());
  }
}
