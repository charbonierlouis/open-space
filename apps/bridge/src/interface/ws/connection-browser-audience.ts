import type { Id } from "@open-space/shared/domain";
import type { BrowserAudience } from "../../application/ports/browser-audience";
import { WatchList } from "../../domain/browser/watch-list";

/**
 * Registre des spectateurs : une `WatchList` par connexion (quatre agents au plus). Adapter du port
 * `BrowserAudience` ; une connexion fermée cesse de regarder (`release`).
 */
export class ConnectionBrowserAudience implements BrowserAudience {
  private readonly lists = new Map<string, WatchList>();

  watch(watcherId: string, agentId: Id): "added" | "already" | "limit_reached" {
    let list = this.lists.get(watcherId);
    if (!list) {
      list = new WatchList();
      this.lists.set(watcherId, list);
    }
    return list.watch(agentId);
  }

  unwatch(watcherId: string, agentId: Id): void {
    const list = this.lists.get(watcherId);
    if (!list) return;
    list.unwatch(agentId);
    if (list.agents().length === 0) this.lists.delete(watcherId);
  }

  isWatched(agentId: Id): boolean {
    return [...this.lists.values()].some((list) => list.isWatching(agentId));
  }

  watchers(agentId: Id): string[] {
    return [...this.lists].filter(([, list]) => list.isWatching(agentId)).map(([id]) => id);
  }

  /** Connexion fermée : elle ne regarde plus rien ; renvoie les agents qu'elle regardait. */
  release(watcherId: string): Id[] {
    const agents = this.lists.get(watcherId)?.agents() ?? [];
    this.lists.delete(watcherId);
    return agents;
  }
}
