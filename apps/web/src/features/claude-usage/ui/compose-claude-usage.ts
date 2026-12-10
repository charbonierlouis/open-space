import { ClaudeUsageStore } from "../application/claude-usage-store";
import { BridgeUsageLink, type ChannelLike } from "../infrastructure/bridge-usage-link";
import { SystemClock } from "../infrastructure/system-clock";

/**
 * Racine de composition du contexte : le lien vers l'utilisation (à travers le canal du bridge) et
 * le magasin observable. Rien n'est écouté avant `store.start()`.
 */
export function composeClaudeUsage(channel: ChannelLike): ClaudeUsageStore {
  return new ClaudeUsageStore(new BridgeUsageLink(channel), new SystemClock());
}
