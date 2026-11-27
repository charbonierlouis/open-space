import type { RejectionReason } from "@open-space/shared/domain";
import { decideHandshake } from "../domain/connection/handshake";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { PairingSecrets } from "./ports/pairing-secrets";
import type { SnapshotSessions } from "./snapshot-sessions";
import type { ReplayPendingPermissions } from "./replay-pending-permissions";

/** Premier message d'une connexion non authentifiée, tel que l'interface le comprend. */
export type AuthenticationAttempt =
  /** Tout sauf un `app.hello` valide (JSON invalide, autre commande, message binaire). */
  { kind: "other" } | { kind: "hello"; protocolVersion: number; token: string };

/** Connexion à authentifier : reçoit l'instantané puis les demandes en attente une fois acceptée. */
export interface ConnectionToAuthenticate extends DomainEventPublisher {
  /** Appelée à la réussite (envoie `bridge.hello`), avant l'instantané et la réémission des demandes. */
  accept(): void;
}

/**
 * Authentifie une connexion (poignée de main, règle du domaine) : refus typé, ou acceptation puis,
 * pour cette connexion seulement, instantané des sessions et réémission des demandes de permission
 * en attente (un onglet rechargé retrouve l'état et les demandes). Rien n'est émis avant l'acceptation.
 */
export class AuthenticateConnection {
  constructor(
    private readonly secrets: PairingSecrets,
    private readonly snapshot: SnapshotSessions,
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
    // Ordre du protocole : bridge.hello, bridge.snapshot, puis les permissions en attente.
    this.snapshot.execute(connection);
    this.replay.execute(connection);
    return null;
  }
}
