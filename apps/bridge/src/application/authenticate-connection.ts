import {
  decideHandshake,
  type HandshakeAttempt,
  type HandshakeDecision,
} from "../domain/connection/handshake";
import type { PairingCodeVerdict, PairingDesk } from "../domain/connection/pairing-desk";
import { supportsAgentActions } from "../domain/organisation/protocol-support";
import type { AgentActionDesk } from "./agent-action-desk";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { PairingSecrets } from "./ports/pairing-secrets";
import type { SnapshotSessions } from "./snapshot-sessions";
import type { ReplayPendingPermissions } from "./replay-pending-permissions";
import type { RotatePairingCode } from "./rotate-pairing-code";
import type { TrackClaudeUsage } from "./track-claude-usage";

/** Premier message d'une connexion non authentifiée, tel que l'interface le comprend. */
export type AuthenticationAttempt =
  | { kind: "other" }
  | { kind: "hello"; protocolVersion: number; maxProtocolVersion?: number; token: string }
  | { kind: "pair"; protocolVersion: number; maxProtocolVersion?: number; code: string };

/** Connexion à authentifier : reçoit l'instantané puis les demandes en attente une fois acceptée. */
export interface ConnectionToAuthenticate extends DomainEventPublisher {
  /** Identifiant de la connexion (rejeu des actions d'organisation, #212) ; absent : aucun rejeu. */
  readonly connectionId?: string;
  /**
   * Appelée à la réussite (envoie `bridge.hello`), avant l'instantané et la réémission des demandes.
   * `protocolVersion` : version négociée, qui règle les messages de toute la session.
   */
  accept(protocolVersion: number): void;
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
 * pour cette connexion seulement, instantané des sessions, utilisation de Claude et réémission des demandes de permission
 * en attente (un onglet rechargé retrouve l'état et les demandes). Rien n'est émis avant l'acceptation.
 */
export class AuthenticateConnection {
  constructor(
    private readonly secrets: PairingSecrets,
    private readonly snapshot: SnapshotSessions,
    private readonly replay: ReplayPendingPermissions,
    private readonly pairing: PairingGate,
    /** Utilisation de Claude (#15) : rejouée à la connexion, juste après l'instantané. */
    private readonly usage: Pick<TrackClaudeUsage, "replayTo">,
    /** Actions d'organisation (#212) : rejouées à une connexion négociée en v23 ou plus. */
    private readonly agentActions?: Pick<AgentActionDesk, "replayTo">,
  ) {}

  /** Renvoie la décision : acceptée (déjà appliquée à la connexion) ou refus à appliquer. */
  execute(
    attempt: AuthenticationAttempt,
    expectedToken: string,
    connection: ConnectionToAuthenticate,
  ): HandshakeDecision {
    const redeemed: { verdict?: PairingCodeVerdict } = {};
    const decision = decideHandshake(
      this.toHandshake(attempt, expectedToken, (verdict) => (redeemed.verdict = verdict)),
    );
    // Le guichet a compté un essai : renouvelle le code ou annonce le verrouillage.
    if (redeemed.verdict) this.pairing.rotation.afterAttempt(redeemed.verdict);
    if (decision.kind !== "accepted") return decision;
    connection.accept(decision.protocolVersion);
    // Ordre du protocole : bridge.hello, bridge.paired (app.pair), bridge.snapshot, claude.usage, permissions en attente.
    if (attempt.kind === "pair") connection.deliverToken(expectedToken);
    this.snapshot.execute(connection);
    this.usage.replayTo(connection);
    this.replay.execute(connection);
    // Après les permission.request en attente : la connexion compte dès lors parmi celles qui répondent.
    if (connection.connectionId !== undefined && supportsAgentActions(decision.protocolVersion)) {
      this.agentActions?.replayTo(connection.connectionId, connection, decision.protocolVersion);
    }
    return decision;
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
          ...maxOf(attempt),
          tokenMatches: () => this.secrets.matches(expectedToken, attempt.token),
        };
      case "pair":
        return {
          kind: "pair",
          protocolVersion: attempt.protocolVersion,
          ...maxOf(attempt),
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

function maxOf(attempt: { maxProtocolVersion?: number }): { maxProtocolVersion?: number } {
  return attempt.maxProtocolVersion === undefined
    ? {}
    : { maxProtocolVersion: attempt.maxProtocolVersion };
}
