import type {
  DiscoveryRefusal,
  DiscoverySourceState,
  ToolDiscoverySource,
} from "@open-space/shared/domain";
import type { CandidateRef } from "./candidate";
import type { DiscoveryOrigin } from "./merge";

/** État d'une source après lecture (le DTO `DiscoverySourceReport` en est la forme de transport). */
export interface DiscoverySourceStatus {
  source: ToolDiscoverySource;
  state: DiscoverySourceState;
}

/** Entrée proposée à l'import : aucun chemin de l'ordinateur. */
export type DiscoveredEntry = {
  entryId: string;
  origins: DiscoveryOrigin[];
  plugin?: string;
  pluginVersion?: string;
} & (
  | { importable: true; tool: CandidateRef & { id: string } }
  | { importable: false; refusal: DiscoveryRefusal; kind: "plugin"; name: string }
);

/** Résultat de `tools.discover` (le DTO `tools.discovered` en est la forme de transport). */
export interface DiscoveryOutcome {
  sources: DiscoverySourceStatus[];
  entries: DiscoveredEntry[];
  truncated: boolean;
}
