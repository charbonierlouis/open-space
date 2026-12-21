import type { Query } from "@anthropic-ai/claude-agent-sdk";
import type { McpServerState } from "../../application/ports/agent-session-launcher";
import { connectorFingerprint, type McpServerConfigShape } from "./connector-fingerprint";

export interface McpStatusWatchOptions {
  /** Délai entre deux interrogations tant que la liste des serveurs n'est pas stable (ms). */
  retryDelayMs: number;
  /** Nombre maximal d'interrogations. */
  maxAttempts: number;
  /** Interrogations consécutives sans changement, sans serveur en attente, qui concluent. */
  stableRounds: number;
  /** Vrai quand la session est terminée : on cesse d'interroger. */
  isClosed: () => boolean;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms).unref());

/**
 * Interroge `mcpServerStatus()` (une fois les serveurs lancés par le moteur) et relaie l'état de
 * TOUS les serveurs chargés par la session avec leur `source` (#290, D2) : le cœur décide de la
 * confiance (connecteur admis, plugin, interne, refusé), jamais cet adapter ni le nom du serveur. Un
 * serveur encore `pending` est réinterrogé ; les connecteurs claude.ai arrivent plusieurs secondes
 * après les autres, d'où quelques interrogations de plus une fois la liste stable. Chaque état
 * définitif n'est relayé qu'une fois. Un échec d'interrogation n'a aucune conséquence sur la session.
 */
export async function watchMcpStatus(
  query: Pick<Query, "mcpServerStatus">,
  report: (states: McpServerState[]) => void,
  options: McpStatusWatchOptions,
): Promise<void> {
  const reported = new Map<string, string>();
  let stable = 0;
  for (let attempt = 0; attempt < options.maxAttempts && !options.isClosed(); attempt += 1) {
    let pending = false;
    let changed = false;
    try {
      const fresh: McpServerState[] = [];
      for (const server of await query.mcpServerStatus()) {
        if (server.status === "pending") {
          pending = true;
          continue;
        }
        const fingerprint = connectorFingerprint(server.config as McpServerConfigShape | undefined);
        const key = `${server.source ?? ""}|${server.status}|${fingerprint ?? ""}`;
        if (reported.get(server.name) === key) continue;
        reported.set(server.name, key);
        changed = true;
        fresh.push({
          name: server.name,
          status: server.status,
          source: server.source,
          ...(fingerprint === undefined ? {} : { fingerprint }),
          readOnlyTools: (server.tools ?? [])
            .filter((tool) => tool.annotations?.readOnly === true)
            .map((tool) => tool.name),
        });
      }
      if (fresh.length > 0) report(fresh);
    } catch {
      return;
    }
    stable = pending || changed ? 0 : stable + 1;
    if (stable >= options.stableRounds) return;
    await sleep(options.retryDelayMs);
  }
}
