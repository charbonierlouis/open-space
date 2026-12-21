import type { BridgeEvent } from "@open-space/shared/contracts";
import {
  CLAUDE_DESKTOP_ENTRY_ID_PATTERN,
  MAX_CLAUDE_DESKTOP_SECRET_COUNT,
  type ClaudeDesktopConnectorEntry,
} from "@open-space/shared/domain";
import type {
  DesktopDiscovery,
  DesktopDiscoveryEntry,
} from "../../application/discover-desktop-connectors";

type Discovered = Extract<BridgeEvent, { type: "connectors.claude_desktop_discovered" }>;

/**
 * Entrée d'import du protocole (#358, v29) depuis le résumé du bridge : `originalName` devient
 * `sourceName`, `proposedName` devient `name`, `address` devient `url`, `reason` devient `refusal`,
 * `unsupported` devient `other`, `null` devient un champ absent. Rien d'autre ne sort : le résumé n'a
 * déjà ni secret, ni argument, ni chemin complet.
 */
function toEntry(entry: DesktopDiscoveryEntry): ClaudeDesktopConnectorEntry {
  const base = {
    entryId: entry.entryId,
    sourceName: entry.originalName,
    secretCount: Math.min(MAX_CLAUDE_DESKTOP_SECRET_COUNT, entry.secretCount),
  };
  const name = entry.proposedName === null ? {} : { name: entry.proposedName };
  if (entry.transport === "unsupported") {
    return {
      ...base,
      transport: "other",
      importable: false,
      refusal: "unsupported_transport",
      ...name,
    };
  }
  const verdict =
    entry.importable || entry.reason === null
      ? { importable: true as const, name: entry.proposedName ?? "" }
      : { importable: false as const, refusal: entry.reason, ...name };
  if (entry.transport === "stdio") {
    return {
      ...base,
      transport: "stdio",
      ...(entry.program === null ? {} : { program: entry.program }),
      ...verdict,
    };
  }
  return {
    ...base,
    transport: entry.transport,
    ...(entry.address === null ? {} : { url: entry.address }),
    ...verdict,
  };
}

/** Résultat de la découverte (cas d'usage) vers l'événement du protocole, sans secret. */
export function toClaudeDesktopDiscovered(discovery: DesktopDiscovery): Discovered {
  if (discovery.state !== "ok") {
    return {
      type: "connectors.claude_desktop_discovered",
      state: discovery.state === "unsupported" ? "unsupported_platform" : discovery.state,
    };
  }
  return {
    type: "connectors.claude_desktop_discovered",
    state: "ok",
    // Un identifiant hors motif ne devrait jamais exister : l'entrée est écartée plutôt qu'envoyée.
    entries: discovery.entries
      .filter((entry) => CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test(entry.entryId))
      .map(toEntry),
    truncated: discovery.truncated,
  };
}
