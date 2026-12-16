import type { ToolProbeBridge } from "../application/tool-probe-bridge";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { BridgeToolProbe } from "../infrastructure/bridge-tool-probe";

/** Racine de composition de la détection d'une adresse : l'adapter sur le canal du bridge. */
export const composeToolProbe = (channel: ChannelLike): ToolProbeBridge =>
  new BridgeToolProbe(channel);
