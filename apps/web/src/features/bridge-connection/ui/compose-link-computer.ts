import { BridgeConnection } from "../application/bridge-connection";
import { PairWithLink, type LinkOutcome } from "../application/pair-with-link";
import { EnvBridgeEndpoint } from "../infrastructure/bridge-endpoint";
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
  );
}

let shared: Promise<LinkOutcome> | null = null;

/**
 * Lance la liaison une seule fois par chargement de la page : le fragment (code à usage unique)
 * n'est pris qu'une fois, hors du cycle de vie de React (StrictMode monte les effets deux fois).
 */
export function pairWithLinkOnce(): Promise<LinkOutcome> {
  shared ??= composePairWithLink().execute();
  return shared;
}
