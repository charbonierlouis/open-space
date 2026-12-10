import type { UsageState } from "../domain/claude-usage";
import type { Dismissals } from "../domain/usage-alert";

/** Ce que le lien annonce : une utilisation observée, une coupure par la limite, ou la perte de l'ordinateur. */
export type UsageNotice =
  | { type: "usage"; usage: UsageState }
  /** Une tâche vient d'être coupée par la limite d'utilisation (`task.failed` `usage_limit`). */
  | { type: "limit_hit" }
  | { type: "unlinked" };

/** Mémoire des alertes acquittées (« Compris »), conservée d'un chargement de page à l'autre. */
export interface DismissalStore {
  load(): Dismissals;
  save(dismissals: Dismissals): void;
}

/** Lien vers l'utilisation de Claude (le bridge, derrière une couche anti-corruption). */
export interface UsageLink {
  subscribe(listener: (notice: UsageNotice) => void): () => void;
}

export interface Clock {
  now(): number;
}
