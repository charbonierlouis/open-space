import type { DiscoveryReport } from "../domain/tool-import";

/** Ce que la découverte signale : la liste, ou la perte du lien. */
export type DiscoveryNotice =
  | { readonly type: "discovered"; readonly report: DiscoveryReport }
  /** La liaison avec l'ordinateur est perdue : la liste et ses `entryId` ne sont plus fiables. */
  | { readonly type: "unlinked" };

/**
 * Port vers la découverte des plugins installés dans Claude Code (le bridge, derrière une couche
 * anti-corruption). Les réponses arrivent par `subscribe`. Depuis #290, seuls les plugins sont
 * découverts : les connecteurs sont lus dans Claude Code (`ClaudeConnectorsBridge`).
 */
export interface ToolDiscoveryBridge {
  /** Demande la liste des plugins installés ; `false` si rien n'est parti. */
  discover(): boolean;
  subscribe(listener: (notice: DiscoveryNotice) => void): () => void;
}
