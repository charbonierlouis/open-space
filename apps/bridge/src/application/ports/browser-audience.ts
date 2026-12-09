import type { Id } from "@open-space/shared/domain";

/**
 * Connexions qui REGARDENT le navigateur d'un agent (`browser.watch`). Le registre est tenu par
 * l'interface (une connexion = un identifiant) ; la règle des quatre agents par connexion est celle
 * de `WatchList`.
 */
export interface BrowserAudience {
  /** Commence à regarder ; idempotent pour un agent déjà regardé. */
  watch(watcherId: string, agentId: Id): "added" | "already" | "limit_reached";
  unwatch(watcherId: string, agentId: Id): void;
  /** Connexions qui regardent cet agent. */
  watchers(agentId: Id): string[];
  /** La connexion est fermée : elle ne regarde plus rien ; renvoie les agents qu'elle regardait. */
  release(watcherId: string): Id[];
  /** Au moins une connexion regarde-t-elle cet agent ? (capture des images seulement dans ce cas) */
  isWatched(agentId: Id): boolean;
}
