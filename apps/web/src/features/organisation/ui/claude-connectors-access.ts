import type { ClaudeConnectorsBridge } from "../application/claude-connectors-bridge";

/**
 * Accès aux connecteurs de Claude Code (#290), fourni par la composition (`src/app`) : ce contexte
 * n'importe pas la connexion au bridge. `available` n'est vrai que si l'ordinateur est relié ET que la
 * version négociée du protocole connaît les connecteurs (v27) : sinon, la section invite à relier
 * l'ordinateur et n'envoie rien.
 */
export interface ClaudeConnectorsAccess {
  readonly available: boolean;
  /** La version négociée connaît l'autorisation automatique (v28, #298) : sinon, l'interrupteur est masqué. */
  readonly trustSupported: boolean;
  readonly bridge: ClaudeConnectorsBridge;
}
