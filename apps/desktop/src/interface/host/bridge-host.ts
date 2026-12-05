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
import { runBridgeHost } from "./run-bridge-host";

/** Laisse au dernier message le temps de partir avant de quitter (canal `parentPort`). */
const FLUSH_DELAY_MS = 50;

const { parentPort } = process as unknown as { parentPort?: ParentPortLike };
const channel: HostChannel = parentPort
  ? parentPortChannel(parentPort)
  : nodeIpcChannel(process as unknown as NodeIpcProcess);

void runBridgeHost(channel, {
  start: startEmbeddedBridge,
  exit: (code) => {
    setTimeout(() => process.exit(code), parentPort ? FLUSH_DELAY_MS : 0);
  },
});
