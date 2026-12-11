import type { ToolSecretsOutcome } from "@open-space/shared/domain";
import type { DiscoveryReport } from "../domain/tool-import";

/** Couple « entrée découverte → outil créé » dont le bridge range les secrets dans le coffre local. */
export interface SecretsToStore {
  readonly entryId: string;
  readonly toolId: string;
}

/** Issue du rangement pour un couple, sans aucune valeur. */
export interface SecretsStoreResult extends SecretsToStore {
  readonly outcome: ToolSecretsOutcome;
}

/** Ce que la découverte signale : la liste, l'issue d'un rangement, ou la perte du lien. */
export type DiscoveryNotice =
  | { readonly type: "discovered"; readonly report: DiscoveryReport }
  | {
      readonly type: "secrets_stored";
      readonly requestId: string;
      readonly results: readonly SecretsStoreResult[];
    }
  /** Le bridge a refusé une demande portant ce `requestId` (le rangement des secrets, par exemple). */
  | { readonly type: "secrets_error"; readonly requestId: string }
  /** La liaison avec l'ordinateur est perdue : la liste et ses `entryId` ne sont plus fiables. */
  | { readonly type: "unlinked" };

/** Demande de rangement des secrets (aucune valeur ne transite : le bridge relit sa source). */
export interface ToolSecretsPort {
  /** `false` si rien n'est parti (ordinateur non relié, version trop ancienne). */
  storeSecrets(requestId: string, entries: readonly SecretsToStore[]): boolean;
}

/**
 * Port vers la découverte des outils installés dans Claude (le bridge, derrière une couche
 * anti-corruption). Les réponses arrivent par `subscribe`.
 */
export interface ToolDiscoveryBridge extends ToolSecretsPort {
  /** Demande la liste des connecteurs et plugins installés ; `false` si rien n'est parti. */
  discover(): boolean;
  subscribe(listener: (notice: DiscoveryNotice) => void): () => void;
}
