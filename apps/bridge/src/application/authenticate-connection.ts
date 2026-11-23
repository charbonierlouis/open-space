import type { RejectionReason } from "@open-space/shared/domain";
import { decideHandshake } from "../domain/connection/handshake";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { PairingSecrets } from "./ports/pairing-secrets";
import type { ReplayPendingPermissions } from "./replay-pending-permissions";

/** Premier message d'une connexion non authentifiée, tel que l'interface le comprend. */
export type AuthenticationAttempt =
  /** Tout sauf un `app.hello` valide (JSON invalide, autre commande, message binaire). */
  { kind: "other" } | { kind: "hello"; protocolVersion: number; token: string };

/** Connexion à authentifier : reçoit les demandes en attente une fois acceptée. */
export interface ConnectionToAuthenticate extends DomainEventPublisher {
  /** Appelée à la réussite, avant la réémission des demandes en attente. */
  accept(): void;
}

/**
 * Authentifie une connexion (poignée de main, règle du domaine) : refus typé, ou acceptation puis
 * réémission, pour cette connexion seulement, des demandes de permission en attente (un onglet
 * rechargé les retrouve).
 */
export class AuthenticateConnection {
  constructor(
    private readonly secrets: PairingSecrets,
    private readonly replay: ReplayPendingPermissions,
  ) {}

  /** Renvoie le refus à appliquer, ou `null` si la connexion est authentifiée. */
  execute(
    attempt: AuthenticationAttempt,
    expectedToken: string,
    connection: ConnectionToAuthenticate,
  ): RejectionReason | null {
    const refusal = decideHandshake(
      attempt.kind === "hello"
        ? {
            kind: "hello",
            protocolVersion: attempt.protocolVersion,
            tokenMatches: () => this.secrets.matches(expectedToken, attempt.token),
          }
        : { kind: "other" },
    );
    if (refusal) return refusal;
    connection.accept();
    this.replay.execute(connection);
    return null;
  }
}
