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

// Traduction de la découverte des plugins installés dans Claude (#148, #290) vers le protocole. Chaque
// champ est recopié un à un : un champ superflu du domaine (clé de doublon, chemin) n'atteint jamais
// le message.

function toSourceReport(status: DiscoverySourceStatus): DiscoverySourceReport {
  return { source: status.source, state: status.state };
}

function toDiscoveredTool(entry: DiscoveredEntry): DiscoveredTool {
  const base = {
    entryId: entry.entryId,
    origins: entry.origins.map((origin) => ({ source: origin.source })),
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
    };
  }
  const { tool } = entry;
  return {
    ...base,
    importable: true,
    tool: { kind: "plugin", id: tool.id, name: tool.name, path: tool.path },
  };
}

/** `tools.discovered` : états de source et entrées, sans chemin de l'ordinateur. */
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
