// Contexte « Liaison des outils » : sonde d'une adresse de serveur MCP (#192). Types du domaine ;
// aucune dépendance technique. Seuls l'issue, le transport et le nom neutralisé sortent du domaine :
// jamais un corps, un en-tête ni un texte du serveur sondé.

export type ProbeTransport = "http" | "sse";

/** Ce que la sonde apprend d'une adresse (forme de `ToolProbeResult`, en termes du domaine). */
export type ProbeResult =
  | { outcome: "open"; transport: ProbeTransport; serverName?: string }
  | { outcome: "oauth" | "key_required"; transport?: ProbeTransport }
  | { outcome: "not_mcp" | "unreachable" | "invalid" | "forbidden_address" | "rate_limited" };

/** Réponse HTTP d'un essai, vue par le domaine : corps borné, jamais relayé. */
export interface ProbeExchange {
  status: number;
  contentType?: string;
  /** En-tête `WWW-Authenticate` du défi, tel que reçu. */
  wwwAuthenticate?: string;
  /** En-tête `Mcp-Session-Id` de la session éventuellement ouverte. */
  sessionId?: string;
  body: string;
}

/** `serverInfo` annoncé par `initialize` (valeurs NON fiables, avant neutralisation). */
export interface ServerInfo {
  name: string;
  title?: string;
}

/** Suite à donner à une réponse. */
export type ProbeStep =
  | { kind: "open"; serverInfo?: ServerInfo }
  | { kind: "challenge"; wwwAuthenticate?: string }
  | { kind: "key_required" }
  | { kind: "try_sse" }
  | { kind: "unreachable" }
  | { kind: "not_mcp" };

/** Raison d'un échec de transport (réseau, délai, arrêt, réponse démesurée, redirection refusée). */
export type ProbeFailureReason =
  "network" | "timeout" | "aborted" | "too_large" | "redirect_refused";
