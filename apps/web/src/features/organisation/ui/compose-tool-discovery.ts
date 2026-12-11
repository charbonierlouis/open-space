import type { ToolDiscoveryBridge } from "../application/tool-discovery-bridge";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { BridgeToolDiscovery } from "../infrastructure/bridge-tool-discovery";

/** Racine de composition de la découverte des outils installés dans Claude : l'adapter sur le canal du bridge. */
export const composeToolDiscovery = (channel: ChannelLike): ToolDiscoveryBridge =>
  new BridgeToolDiscovery(channel);
