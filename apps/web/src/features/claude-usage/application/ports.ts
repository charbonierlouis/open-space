import type { UsageState } from "../domain/claude-usage";

/** Ce que le lien annonce : une utilisation observée, ou la perte de l'ordinateur. */
export type UsageNotice = { type: "usage"; usage: UsageState } | { type: "unlinked" };

/** Lien vers l'utilisation de Claude (le bridge, derrière une couche anti-corruption). */
export interface UsageLink {
  subscribe(listener: (notice: UsageNotice) => void): () => void;
}

export interface Clock {
  now(): number;
}
