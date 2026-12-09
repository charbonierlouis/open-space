import type { BridgeState } from "../domain/connection-state";
import { OPEN_TIMEOUT_MS } from "../domain/connection-state";
import { parseLinkInvitation, type LinkInvitation } from "../domain/link-invitation";
import { createPairing } from "../domain/pairing";
import type { BridgeConnection } from "./bridge-connection";
import type { BridgeEndpoint, Clock, LinkedSignal, LinkFragment, PairingStore } from "./ports";

/** Issue d'une liaison par lien. */
export type LinkOutcome =
  /** Ordinateur relié : le token et le port sont enregistrés. */
  | "paired"
  /** Code périmé, remplacé ou déjà utilisé. */
  | "expired_or_used"
  | "too_many_attempts"
  /** Aucune réponse de l'application (socket jamais ouvert). */
  | "bridge_unreachable"
  /** Assistant trop ancien (aucune mise à jour possible sans token : l'application doit se mettre à jour). */
  | "protocol_mismatch"
  /** Cette page est trop ancienne pour l'assistant : il faut la recharger. */
  | "app_outdated"
  /** Liaison perdue après l'envoi du code : il n'est jamais renvoyé. */
  | "interrupted"
  /** Fragment présent mais invalide (lien coupé, abîmé) : rien n'a été envoyé. */
  | "incomplete"
  /** Aucun fragment : page ouverte à la main, il n'y a rien à relier (écran de téléchargement, #82). */
  | "no_invitation";

/** Tentatives d'ouverture sans succès au bout desquelles l'application est jugée introuvable. */
export const MAX_OPEN_ATTEMPTS = 3;

/**
 * Cas d'usage : relier l'ordinateur à partir de l'invitation du fragment de l'URL (#80). Réutilise
 * la connexion existante (`Pair`, reconnexion, délais) sans dupliquer l'appairage. Le port n'est
 * enregistré, avec le token, qu'à `bridge.paired` ; le code n'est jamais stocké. La connexion est
 * arrêtée à la fin : la page d'accueil se reconnecte avec le token (`app.hello`).
 * Exécuté une seule fois par instance : les appels suivants renvoient la même issue.
 */
export class PairWithLink {
  private outcome: Promise<LinkOutcome> | null = null;

  constructor(
    private readonly connection: BridgeConnection,
    private readonly store: PairingStore,
    private readonly endpoint: BridgeEndpoint,
    private readonly fragment: LinkFragment,
    private readonly clock: Clock,
    private readonly linked: LinkedSignal,
  ) {}

  execute(): Promise<LinkOutcome> {
    this.outcome ??= this.run();
    return this.outcome;
  }

  private run(): Promise<LinkOutcome> {
    // Le fragment est pris (donc effacé) dans tous les cas, avant toute autre chose.
    // Si la lecture échoue (ex. `replaceState` refusé), rien n'a été envoyé : lien incomplet.
    let hash: string;
    try {
      hash = this.fragment.take();
    } catch {
      return Promise.resolve("incomplete");
    }
    if (hash === "" || hash === "#") return Promise.resolve("no_invitation");
    const invitation = parseLinkInvitation(hash);
    if (!invitation) return Promise.resolve("incomplete");
    return new Promise((resolve) => this.pair(invitation, resolve));
  }

  private pair(invitation: LinkInvitation, resolve: (outcome: LinkOutcome) => void): void {
    const startedAt = this.clock.now();
    let settled = false;
    let unsubscribe: (() => void) | null = null;
    const finish = (outcome: LinkOutcome) => {
      if (settled) return;
      settled = true;
      unsubscribe?.();
      this.connection.stop();
      resolve(outcome);
    };
    const onState = (state: BridgeState) => {
      const outcome = this.outcomeOf(state, startedAt);
      if (outcome) finish(outcome);
    };
    unsubscribe = this.connection.subscribe(onState);
    this.connection.start(
      this.endpoint.urlFor(invitation.port),
      { kind: "code", code: invitation.code },
      {
        onTokenIssued: (token) => {
          const pairing = createPairing(token, invitation.port);
          if (!pairing) return finish("interrupted");
          this.store.save(pairing);
          // Après l'enregistrement : les autres onglets savent que l'ordinateur est relié (jamais le token).
          this.linked.notifyPaired();
          finish("paired");
        },
      },
    );
  }

  /** Issue finale d'un état de la connexion, ou `null` tant que la liaison peut encore aboutir. */
  private outcomeOf(state: BridgeState, startedAt: number): LinkOutcome | null {
    switch (state.status) {
      case "rejected":
        return rejectionOutcome(state);
      case "update_required":
        return "protocol_mismatch";
      case "disconnected":
        // Une perte après l'envoi du code est déjà « interrompue » (rejected) : ici, le socket ne
        // s'est jamais ouvert.
        return state.attempt >= MAX_OPEN_ATTEMPTS || this.clock.now() - startedAt >= OPEN_TIMEOUT_MS
          ? "bridge_unreachable"
          : null;
      default:
        return null;
    }
  }
}

function rejectionOutcome(state: BridgeState): LinkOutcome {
  switch (state.rejection) {
    case "invalid_code":
      return "expired_or_used";
    case "too_many_attempts":
      return "too_many_attempts";
    case "protocol_mismatch":
      return state.outdated === "app" ? "app_outdated" : "protocol_mismatch";
    default:
      return "interrupted";
  }
}
