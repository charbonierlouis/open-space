import type { ClaudeConnectorsBridge } from "../application/claude-connectors-bridge";
import { BridgeClaudeConnectors } from "../infrastructure/bridge-claude-connectors";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";

/** Racine de composition des connecteurs de Claude Code (#290) : l'adapter sur le canal du bridge. */
export const composeClaudeConnectors = (channel: ChannelLike): ClaudeConnectorsBridge =>
  new BridgeClaudeConnectors(channel);
