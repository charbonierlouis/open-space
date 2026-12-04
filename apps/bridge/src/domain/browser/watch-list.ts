import type { Id } from "@open-space/shared/domain";

/** Nombre maximal d'agents qu'une même connexion regarde à la fois. */
export const MAX_WATCHED_AGENTS = 4;

/** Agents regardés par UNE connexion (jusqu'à `unwatch` ou la fermeture de la connexion). */
export class WatchList {
  private readonly watched = new Set<Id>();

  watch(agentId: Id): "added" | "already" | "limit_reached" {
    if (this.watched.has(agentId)) return "already";
    if (this.watched.size >= MAX_WATCHED_AGENTS) return "limit_reached";
    this.watched.add(agentId);
    return "added";
  }

  unwatch(agentId: Id): boolean {
    return this.watched.delete(agentId);
  }

  isWatching(agentId: Id): boolean {
    return this.watched.has(agentId);
  }

  agents(): Id[] {
    return [...this.watched];
  }
}
