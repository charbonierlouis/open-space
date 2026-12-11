import type {
  DiscoveryRefusal,
  DiscoverySourceState,
  ToolDiscoverySource,
  ToolTransport,
} from "@open-space/shared/domain";
import type { CandidateRef } from "./candidate";
import type { DiscoveryOrigin } from "./merge";

/** État d'une source après lecture (le DTO `DiscoverySourceReport` en est la forme de transport). */
export interface DiscoverySourceStatus {
  source: ToolDiscoverySource;
  state: DiscoverySourceState;
  /** Nom du projet d'un `.mcp.json` en échec ; jamais son chemin. */
  project?: string;
}

/** Entrée proposée à l'import : aucun secret, aucun chemin de l'ordinateur. */
export type DiscoveredEntry = {
  entryId: string;
  origins: DiscoveryOrigin[];
  secretCount: number;
  /** Secrets que le bridge rangerait à la demande (littéraux seulement, voir `storableSecretCount`). */
  storableSecretCount: number;
  plugin?: string;
  pluginVersion?: string;
} & (
  | { importable: true; tool: CandidateRef & { id: string } }
  | {
      importable: false;
      refusal: DiscoveryRefusal;
      kind: "connector" | "plugin";
      name: string;
      transport?: ToolTransport;
    }
);

/** Résultat de `tools.discover` (le DTO `tools.discovered` en est la forme de transport). */
export interface DiscoveryOutcome {
  sources: DiscoverySourceStatus[];
  entries: DiscoveredEntry[];
  truncated: boolean;
}
