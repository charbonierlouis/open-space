import { BridgeConnection } from "../application/bridge-connection";
import { ChangeBridgePort } from "../application/change-bridge-port";
import { ConnectToBridge } from "../application/connect-to-bridge";
import { DisconnectFromBridge } from "../application/disconnect-from-bridge";
import { ForgetToken } from "../application/forget-token";
import { ObserveBridgeConnection } from "../application/observe-bridge-connection";
import { LoadPairing } from "../application/load-pairing";
import { RequestBridgeUpdate } from "../application/request-bridge-update";
import { effectiveMinBridgeVersionFromEnv } from "../infrastructure/min-bridge-version";
import { EnvBridgeEndpoint } from "../infrastructure/bridge-endpoint";
import { BrowserScheduler } from "../infrastructure/browser-scheduler";
import { BrowserWebSocketTransport } from "../infrastructure/browser-websocket-transport";
import { BrowserPairingStore } from "../infrastructure/browser-pairing-store";
import { MathRandom } from "../infrastructure/math-random";
import { SystemClock } from "../infrastructure/system-clock";

/**
 * Racine de composition de la fonctionnalité : instancie les adapters et les cas d'usage. Aucun
 * adapter n'accède au navigateur à la construction (le rendu serveur reste possible).
 */
export function composeBridgeConnection() {
  const endpoint = new EnvBridgeEndpoint();
  const store = new BrowserPairingStore();
  const connection = new BridgeConnection({
    transport: new BrowserWebSocketTransport(),
    scheduler: new BrowserScheduler(),
    clock: new SystemClock(),
    random: new MathRandom(),
    minBridgeVersion: effectiveMinBridgeVersionFromEnv(),
  });
  return {
    channel: connection.channel,
    defaultPort: () => endpoint.defaultPort(),
    observeBridgeConnection: new ObserveBridgeConnection(connection),
    loadPairing: new LoadPairing(store, endpoint),
    connectToBridge: new ConnectToBridge(connection, store, endpoint),
    changeBridgePort: new ChangeBridgePort(connection, store, endpoint),
    disconnectFromBridge: new DisconnectFromBridge(connection),
    forgetToken: new ForgetToken(connection, store),
    requestBridgeUpdate: new RequestBridgeUpdate(connection, () => crypto.randomUUID()),
  };
}
