import type { InboundBridgeMessage, OutboundBridgeMessage } from "../domain/bridge-message";

/** Ce que le canal annonce à ses abonnés. */
export type ChannelSignal =
  /** Message du bridge reçu pendant la session authentifiée courante. */
  | {
      type: "message";
      message: InboundBridgeMessage;
      /** Snapshot rejoué à un abonné tardif (peut être ancien) ; absent pour un message en direct. */
      replayed?: true;
    }
  /** La session authentifiée est perdue (fermeture, silence, arrêt, remplacement). */
  | { type: "unlinked" };

/**
 * Canal neutre vers le bridge, offert aux autres contextes : ils y lisent les messages et y
 * déposent leurs commandes, sans rien savoir de l'authentification ni de la reconnexion.
 */
export interface BridgeChannel {
  subscribe(listener: (signal: ChannelSignal) => void): () => void;
  /** `false` si la session n'est pas authentifiée ; `app.hello` est toujours refusé. */
  post(message: OutboundBridgeMessage): boolean;
}
