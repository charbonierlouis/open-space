// Script exécuté dans le `utilityProcess` d'Electron (le Node embarqué). Hors Electron (tests
// d'intégration), il est lancé par `child_process.fork` et dialogue par le canal IPC de Node.
import { startEmbeddedBridge } from "open-space-bridge/embedded";
import {
  nodeIpcChannel,
  parentPortChannel,
  type HostChannel,
  type NodeIpcProcess,
  type ParentPortLike,
} from "./host-channel";
import { DEFAULT_CONSENT_TIMEOUT_MS } from "./shell-local-consent";
import { runBridgeHost } from "./run-bridge-host";

/** Laisse au dernier message le temps de partir avant de quitter (canal `parentPort`). */
const FLUSH_DELAY_MS = 50;

/**
 * Délai de l'accord local réglable pour les tests d'intégration (`OPEN_SPACE_CONSENT_TIMEOUT_MS`) :
 * jamais plus long que le défaut (120 s), un réglage invalide est ignoré. Raccourcir le délai ne fait
 * que refuser plus vite.
 */
function consentTimeoutMs(raw: string | undefined): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 && value <= DEFAULT_CONSENT_TIMEOUT_MS
    ? value
    : DEFAULT_CONSENT_TIMEOUT_MS;
}

const { parentPort } = process as unknown as { parentPort?: ParentPortLike };
const channel: HostChannel = parentPort
  ? parentPortChannel(parentPort)
  : nodeIpcChannel(process as unknown as NodeIpcProcess);

void runBridgeHost(channel, {
  start: startEmbeddedBridge,
  consent: { timeoutMs: consentTimeoutMs(process.env.OPEN_SPACE_CONSENT_TIMEOUT_MS) },
  exit: (code) => {
    setTimeout(() => process.exit(code), parentPort ? FLUSH_DELAY_MS : 0);
  },
});
