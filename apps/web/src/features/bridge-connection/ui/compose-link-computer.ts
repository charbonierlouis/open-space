import { BridgeConnection } from "../application/bridge-connection";
import { PairWithLink, type LinkOutcome } from "../application/pair-with-link";
import { EnvBridgeEndpoint } from "../infrastructure/bridge-endpoint";
import { BroadcastLinkedSignal } from "../infrastructure/broadcast-linked-signal";
import { BrowserLinkFragment } from "../infrastructure/browser-link-fragment";
import { BrowserPairingStore } from "../infrastructure/browser-pairing-store";
import { BrowserScheduler } from "../infrastructure/browser-scheduler";
import { BrowserWebSocketTransport } from "../infrastructure/browser-websocket-transport";
import { MathRandom } from "../infrastructure/math-random";
import { SystemClock } from "../infrastructure/system-clock";

/** Racine de composition de la liaison par lien (`/relier`) : aucun accès au navigateur à la construction. */
function composePairWithLink(): PairWithLink {
  const clock = new SystemClock();
  const connection = new BridgeConnection({
    transport: new BrowserWebSocketTransport(),
    scheduler: new BrowserScheduler(),
    clock,
    random: new MathRandom(),
  });
  return new PairWithLink(
    connection,
    new BrowserPairingStore(),
    new EnvBridgeEndpoint(),
    new BrowserLinkFragment(),
    clock,
    new BroadcastLinkedSignal(),
  );
}

/**
 * Ne compose et n'exécute la liaison qu'une fois : le fragment (code à usage unique) n'est pris
 * qu'une fois par chargement, hors du cycle de vie de React (StrictMode monte les effets deux fois).
 */
export function onceLink(
  compose: () => { execute(): Promise<LinkOutcome> },
): () => Promise<LinkOutcome> {
  let shared: Promise<LinkOutcome> | null = null;
  return () => (shared ??= compose().execute());
}

export const pairWithLinkOnce = onceLink(composePairWithLink);
