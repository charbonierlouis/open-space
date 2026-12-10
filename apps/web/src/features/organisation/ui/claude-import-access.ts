import type { ToolDiscoveryBridge } from "../application/tool-discovery-bridge";

/**
 * Accès à « Importer depuis mon Claude » (#148), fourni par la composition (`src/app`) : ce contexte
 * n'importe pas la connexion au bridge. `available` n'est vrai que si l'ordinateur est relié ET que la
 * version négociée du protocole connaît la découverte (v16) : sinon, pas de bouton.
 */
export interface ClaudeImportAccess {
  readonly available: boolean;
  readonly bridge: ToolDiscoveryBridge;
}
