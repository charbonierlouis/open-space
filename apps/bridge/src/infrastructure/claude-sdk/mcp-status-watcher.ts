import type { Query } from "@anthropic-ai/claude-agent-sdk";
import type { McpServerState } from "../../application/ports/agent-session-launcher";

export interface McpStatusWatchOptions {
  /** Délai entre deux interrogations tant qu'un serveur est encore en attente (ms). */
  retryDelayMs: number;
  /** Nombre maximal d'interrogations. */
  maxAttempts: number;
  /** Vrai quand la session est terminée : on cesse d'interroger. */
  isClosed: () => boolean;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms).unref());

/**
 * Interroge `mcpServerStatus()` (une fois les serveurs lancés par le moteur) et relaie l'état des
 * serveurs reliés de la session (`toolIds`) : jamais le serveur de verdict ni un serveur inconnu.
 * Un serveur encore `pending` est réinterrogé quelques fois ; chaque état définitif n'est relayé
 * qu'une fois. Un échec d'interrogation n'a aucune conséquence sur la session (au mieux).
 */
export async function watchMcpStatus(
  query: Pick<Query, "mcpServerStatus">,
  toolIds: ReadonlySet<string>,
  report: (states: McpServerState[]) => void,
  options: McpStatusWatchOptions,
): Promise<void> {
  const reported = new Map<string, string>();
  for (let attempt = 0; attempt < options.maxAttempts && !options.isClosed(); attempt += 1) {
    let pending = false;
    try {
      const fresh: McpServerState[] = [];
      for (const server of await query.mcpServerStatus()) {
        if (!toolIds.has(server.name)) continue;
        if (server.status === "pending") {
          pending = true;
          continue;
        }
        if (reported.get(server.name) === server.status) continue;
        reported.set(server.name, server.status);
        fresh.push({
          name: server.name,
          status: server.status,
          readOnlyTools: (server.tools ?? [])
            .filter((tool) => tool.annotations?.readOnly === true)
            .map((tool) => tool.name),
        });
      }
      if (fresh.length > 0) report(fresh);
    } catch {
      return;
    }
    if (!pending) return;
    await sleep(options.retryDelayMs);
  }
}
