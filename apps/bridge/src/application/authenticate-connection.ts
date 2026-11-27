import type { RejectionReason } from "@open-space/shared/domain";
import { decideHandshake, type HandshakeAttempt } from "../domain/connection/handshake";
import type { PairingCodeVerdict, PairingDesk } from "../domain/connection/pairing-desk";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { PairingSecrets } from "./ports/pairing-secrets";
import type { SnapshotSessions } from "./snapshot-sessions";
import type { ReplayPendingPermissions } from "./replay-pending-permissions";
import type { RotatePairingCode } from "./rotate-pairing-code";

/** Premier message d'une connexion non authentifiée, tel que l'interface le comprend. */
export type AuthenticationAttempt =
  | { kind: "other" }
  | { kind: "hello"; protocolVersion: number; token: string }
  | { kind: "pair"; protocolVersion: number; code: string };

/** Connexion à authentifier : reçoit l'instantané puis les demandes en attente une fois acceptée. */
export interface ConnectionToAuthenticate extends DomainEventPublisher {
  /** Appelée à la réussite (envoie `bridge.hello`), avant l'instantané et la réémission des demandes. */
  accept(): void;
  /** Livre le token à cette connexion seulement (`bridge.paired`), après `accept`, pour `app.pair`. */
  deliverToken(token: string): void;
}

/** Collaborateurs de l'appairage par code court. */
export interface PairingGate {
  desk: PairingDesk;
  /** Renouvelle le code après un appairage et annonce un éventuel verrouillage. */
  rotation: Pick<RotatePairingCode, "afterAttempt">;
  clock: Clock;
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
    private readonly pairing: PairingGate,
  ) {}

  /** Renvoie le refus à appliquer, ou `null` si la connexion est authentifiée. */
  execute(
    attempt: AuthenticationAttempt,
    expectedToken: string,
    connection: ConnectionToAuthenticate,
  ): RejectionReason | null {
    const redeemed: { verdict?: PairingCodeVerdict } = {};
    const refusal = decideHandshake(
      this.toHandshake(attempt, expectedToken, (verdict) => (redeemed.verdict = verdict)),
    );
    // Le guichet a compté un essai : renouvelle le code ou annonce le verrouillage.
    if (redeemed.verdict) this.pairing.rotation.afterAttempt(redeemed.verdict);
    if (refusal) return refusal;
    connection.accept();
    // Ordre du protocole : bridge.hello, bridge.paired (app.pair), bridge.snapshot, permissions en attente.
    if (attempt.kind === "pair") connection.deliverToken(expectedToken);
    this.snapshot.execute(connection);
    this.replay.execute(connection);
    return null;
  }

  private toHandshake(
    attempt: AuthenticationAttempt,
    expectedToken: string,
    onVerdict: (verdict: PairingCodeVerdict) => void,
  ): HandshakeAttempt {
    switch (attempt.kind) {
      case "hello":
        return {
          kind: "hello",
          protocolVersion: attempt.protocolVersion,
          tokenMatches: () => this.secrets.matches(expectedToken, attempt.token),
        };
      case "pair":
        return {
          kind: "pair",
          protocolVersion: attempt.protocolVersion,
          redeemCode: () => {
            const verdict = this.pairing.desk.redeem(
              (expected) => this.secrets.matches(expected, attempt.code),
              this.pairing.clock.now(),
            );
            onVerdict(verdict);
            return verdict;
          },
        };
      case "other":
        return { kind: "other" };
    }
  }
}
