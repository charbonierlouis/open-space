import type { ToolLinkBridge } from "../application/tool-link-bridge";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { BridgeToolLink } from "../infrastructure/bridge-tool-link";

/** Racine de composition de la liaison des outils : la couche anti-corruption sur le canal du bridge. */
export const composeToolLink = (
  channel: ChannelLike,
  negotiatedVersion: () => number | null = () => null,
): ToolLinkBridge => new BridgeToolLink(channel, negotiatedVersion);
