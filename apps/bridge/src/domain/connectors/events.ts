import type { ClaudeConnector } from "@open-space/shared/domain";

/** Ce que le bridge sait des connecteurs Claude Code : une liste, ou rien (lecture impossible). */
export type ConnectorsListing =
  { state: "ok"; connectors: ClaudeConnector[]; truncated: boolean } | { state: "unavailable" };

/**
 * La liste des connecteurs Claude Code a changé (après un ajout, une connexion, un retrait, ou un
 * état vu pendant une session). Diffusé à toutes les connexions.
 */
export interface ConnectorsListed {
  kind: "ConnectorsListed";
  listing: ConnectorsListing;
}

export type ConnectorEvent = ConnectorsListed;
