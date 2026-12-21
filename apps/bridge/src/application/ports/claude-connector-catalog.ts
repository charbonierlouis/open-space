import type { RawMcpServer } from "../../domain/connectors/connector-catalog";

/**
 * Lecture des serveurs MCP tels que le binaire Claude du bridge les voit (D1, D3) : sans tour de
 * modèle, dans un dossier de travail neutre. Rend la liste BRUTE ; le filtrage sur `source`, le
 * nettoyage et le tri sont des règles du domaine (`buildConnectorList`).
 */
export interface ClaudeConnectorCatalog {
  /** Rejette si la lecture est impossible (binaire introuvable, délai dépassé, échec du SDK). */
  read(signal?: AbortSignal): Promise<readonly RawMcpServer[]>;
}
