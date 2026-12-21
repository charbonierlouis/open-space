import type { ToolDiscoveryBridge } from "../application/tool-discovery-bridge";
import type { ClaudeConnectorsBridge } from "../application/claude-connectors-bridge";

/**
 * Accès à « Importer depuis mon Claude » (#148), fourni par la composition (`src/app`) : ce contexte
 * n'importe pas la connexion au bridge. `available` n'est vrai que si l'ordinateur est relié ET que la
 * version négociée du protocole connaît la découverte (v16) : sinon, pas de bouton.
 */
export interface ClaudeImportAccess {
  readonly available: boolean;
  readonly bridge: ToolDiscoveryBridge;
}

/**
 * Accès à l'import des connecteurs de Claude Desktop (#359), fourni par la composition (`src/app`) à la
 * seule fenêtre Outils : la boîte « Créer une entreprise » n'en reçoit pas (un import y serait immédiat
 * et irréversible, alors que la création peut encore être annulée). `available` n'est vrai que si
 * l'ordinateur est relié ET que la version négociée du protocole connaît l'import (v29) : sinon, pas
 * de groupe et aucune erreur.
 */
export interface ClaudeDesktopImportAccess {
  readonly available: boolean;
  readonly bridge: ClaudeConnectorsBridge;
}
