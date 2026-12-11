import type {
  BridgeEvent,
  DiscoveredTool,
  DiscoverySourceReport,
} from "@open-space/shared/contracts";
import type {
  DiscoveredEntry,
  DiscoverySourceStatus,
  DiscoveryOutcome,
} from "../../domain/tools/discovery/discovery-outcome";
import type { SecretsResult } from "../../application/store-discovered-secrets";

// Traduction de la découverte des outils installés dans Claude (#148) vers le protocole. Chaque champ
// est recopié un à un : un champ superflu du domaine (secrets, clé de doublon, chemin) n'atteint
// jamais le message.

function toSourceReport(status: DiscoverySourceStatus): DiscoverySourceReport {
  return {
    source: status.source,
    state: status.state,
    ...(status.project === undefined ? {} : { project: status.project }),
  };
}

function toDiscoveredTool(entry: DiscoveredEntry): DiscoveredTool {
  const base = {
    entryId: entry.entryId,
    origins: entry.origins.map((origin) => ({
      source: origin.source,
      ...(origin.project === undefined ? {} : { project: origin.project }),
    })),
    secretCount: entry.secretCount,
    // TODO(#148) : provisoire ; le domaine doit compter les seuls en-têtes et variables `env`
    // littéraux (ni parties retirées de l'URL, ni `${VAR}`) — bridge-engineer.
    storableSecretCount: entry.secretCount,
    ...(entry.plugin === undefined ? {} : { plugin: entry.plugin }),
    ...(entry.pluginVersion === undefined ? {} : { pluginVersion: entry.pluginVersion }),
  };
  if (!entry.importable) {
    return {
      ...base,
      importable: false,
      refusal: entry.refusal,
      kind: entry.kind,
      name: entry.name,
      ...(entry.transport === undefined ? {} : { transport: entry.transport }),
    };
  }
  const { tool } = entry;
  switch (tool.kind) {
    case "plugin":
      return {
        ...base,
        importable: true,
        tool: { kind: "plugin", id: tool.id, name: tool.name, path: tool.path },
      };
    case "connector":
      return {
        ...base,
        importable: true,
        tool:
          tool.transport === "stdio"
            ? {
                kind: "connector",
                id: tool.id,
                name: tool.name,
                transport: "stdio",
                command: tool.command,
              }
            : {
                kind: "connector",
                id: tool.id,
                name: tool.name,
                transport: tool.transport,
                url: tool.url,
              },
      };
  }
}

/** `tools.discovered` : états de source et entrées, sans secret ni chemin de l'ordinateur. */
export function toToolsDiscovered(
  outcome: DiscoveryOutcome,
): Extract<BridgeEvent, { type: "tools.discovered" }> {
  return {
    type: "tools.discovered",
    sources: outcome.sources.map(toSourceReport),
    entries: outcome.entries.map(toDiscoveredTool),
    truncated: outcome.truncated,
  };
}

/** `tools.secrets_stored` : une issue par couple, sans valeur. */
export function toToolsSecretsStored(
  requestId: string,
  results: readonly SecretsResult[],
): Extract<BridgeEvent, { type: "tools.secrets_stored" }> {
  return {
    type: "tools.secrets_stored",
    requestId,
    results: results.map(({ entryId, toolId, outcome }) => ({ entryId, toolId, outcome })),
  };
}
