import type { McpServerConfiguration } from "../../domain/connectors/connector-draft";

/** Pourquoi la CLI Claude n'a pas pu ajouter ou retirer un serveur : la raison, jamais sa sortie. */
export type ClaudeMcpCliFailure = "binary_not_found" | "already_exists" | "timeout" | "failed";

export class ClaudeMcpCliError extends Error {
  constructor(readonly reason: ClaudeMcpCliFailure) {
    super(`claude mcp : ${reason}`);
    this.name = "ClaudeMcpCliError";
  }
}

/**
 * `claude mcp add-json` et `claude mcp remove` en portée utilisateur, exécutés par le binaire Claude
 * du bridge. Appelés seulement après l'accord LOCAL de l'utilisateur.
 */
export interface ClaudeMcpCli {
  /**
   * Ajoute le serveur `name` : la configuration (secrets compris) passe par l'entrée standard, jamais
   * par les arguments du processus. Rejette avec `ClaudeMcpCliError`.
   */
  add(name: string, configuration: McpServerConfiguration, signal?: AbortSignal): Promise<void>;
  /** Retire `name` ; `not_found` si la CLI dit qu'il n'existe pas (le but est atteint). */
  remove(name: string, signal?: AbortSignal): Promise<"removed" | "not_found">;
}
