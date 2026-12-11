import {
  DISCOVERY_ENTRY_ID_PATTERN,
  DISCOVERY_REFUSALS,
  DISCOVERY_SOURCE_STATES,
  MAX_DISCOVERED_SECRET_COUNT,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_STORED_SECRETS_ENTRIES,
  MAX_TOOL_ID_LENGTH,
  TOOL_DISCOVERY_SOURCES,
  TOOL_ID_PATTERN,
  TOOL_SECRETS_OUTCOMES,
  TOOL_TRANSPORTS,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
  type ToolSecretsOutcome,
  type ToolTransport,
} from "@open-space/shared/domain";
import type {
  DiscoveryNotice,
  SecretsStoreResult,
  SecretsToStore,
  ToolDiscoveryBridge,
} from "../application/tool-discovery-bridge";
import type { ToolRef } from "../domain/tool";
import type {
  DiscoveryReport,
  ImportEntry,
  ImportOrigin,
  ImportSourceReport,
} from "../domain/tool-import";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

const text = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.length >= 1 && value.length <= max ? value : undefined;

function toOrigin(value: unknown): ImportOrigin | null {
  if (!isObject(value) || !isOneOf(value.source, TOOL_DISCOVERY_SOURCES)) return null;
  const project = text(value.project, 255);
  const source: ToolDiscoverySource = value.source;
  return project !== undefined ? { source, project } : { source };
}

function toSourceReport(value: unknown): ImportSourceReport | null {
  if (!isObject(value)) return null;
  if (!isOneOf(value.source, TOOL_DISCOVERY_SOURCES)) return null;
  if (!isOneOf(value.state, DISCOVERY_SOURCE_STATES)) return null;
  const project = text(value.project, 255);
  const state: DiscoverySourceState = value.state;
  return { source: value.source, state, ...(project !== undefined && { project }) };
}

/** Référence importable recopiée champ par champ : une liste fermée, aucun secret ne peut suivre. */
function toToolRef(value: unknown): ToolRef | null {
  if (!isObject(value)) return null;
  const { id, kind, name } = value;
  if (typeof id !== "string" || id.length > MAX_TOOL_ID_LENGTH || !TOOL_ID_PATTERN.test(id)) {
    return null;
  }
  if (kind !== "connector" && kind !== "plugin") return null;
  if (typeof name !== "string" || name === "") return null;
  const transport = isOneOf(value.transport, TOOL_TRANSPORTS) ? value.transport : undefined;
  return {
    id,
    kind,
    name,
    ...(transport !== undefined && { transport }),
    ...(typeof value.url === "string" && { url: value.url }),
    ...(typeof value.command === "string" && { command: value.command }),
    ...(typeof value.path === "string" && { path: value.path }),
  };
}

function toEntry(value: unknown): ImportEntry | null {
  if (!isObject(value)) return null;
  const { entryId, origins, secretCount, importable } = value;
  if (typeof entryId !== "string" || !DISCOVERY_ENTRY_ID_PATTERN.test(entryId)) return null;
  if (!Array.isArray(origins)) return null;
  const mapped = origins
    .slice(0, MAX_DISCOVERY_SOURCE_REPORTS)
    .map(toOrigin)
    .filter((origin): origin is ImportOrigin => origin !== null);
  if (mapped.length === 0) return null;
  if (
    typeof secretCount !== "number" ||
    !Number.isInteger(secretCount) ||
    secretCount < 0 ||
    secretCount > MAX_DISCOVERED_SECRET_COUNT
  ) {
    return null;
  }
  if (
    typeof value.storableSecretCount !== "number" ||
    !Number.isInteger(value.storableSecretCount) ||
    value.storableSecretCount < 0 ||
    value.storableSecretCount > secretCount
  ) {
    return null;
  }
  const storableSecretCount = value.storableSecretCount;
  const plugin = text(value.plugin, 80);
  const pluginVersion = text(value.pluginVersion, 64);
  const base = {
    entryId,
    origins: mapped,
    secretCount,
    storableSecretCount,
    ...(plugin !== undefined && { plugin }),
    ...(pluginVersion !== undefined && { pluginVersion }),
  };
  if (importable === true) {
    const tool = toToolRef(value.tool);
    return tool ? { ...base, importable: true, tool } : null;
  }
  if (importable !== false) return null;
  if (!isOneOf(value.refusal, DISCOVERY_REFUSALS)) return null;
  if (value.kind !== "connector" && value.kind !== "plugin") return null;
  if (typeof value.name !== "string" || value.name === "") return null;
  const refusal: DiscoveryRefusal = value.refusal;
  const transport: ToolTransport | undefined = isOneOf(value.transport, TOOL_TRANSPORTS)
    ? value.transport
    : undefined;
  return {
    ...base,
    importable: false,
    refusal,
    kind: value.kind,
    name: value.name,
    ...(transport !== undefined && { transport }),
  };
}

function toReport(m: ChannelMessage): DiscoveryReport | null {
  if (!Array.isArray(m.sources) || !Array.isArray(m.entries)) return null;
  if (typeof m.truncated !== "boolean") return null;
  return {
    sources: m.sources
      .slice(0, MAX_DISCOVERY_SOURCE_REPORTS)
      .map(toSourceReport)
      .filter((report): report is ImportSourceReport => report !== null),
    entries: m.entries
      .slice(0, MAX_DISCOVERED_TOOLS)
      .map(toEntry)
      .filter((entry): entry is ImportEntry => entry !== null),
    truncated: m.truncated,
  };
}

function toResult(value: unknown): SecretsStoreResult | null {
  if (!isObject(value)) return null;
  const { entryId, toolId, outcome } = value;
  if (typeof entryId !== "string" || !DISCOVERY_ENTRY_ID_PATTERN.test(entryId)) return null;
  if (typeof toolId !== "string" || !TOOL_ID_PATTERN.test(toolId)) return null;
  if (!isOneOf(outcome, TOOL_SECRETS_OUTCOMES)) return null;
  const checked: ToolSecretsOutcome = outcome;
  return { entryId, toolId, outcome: checked };
}

function toNotice(m: ChannelMessage): DiscoveryNotice | null {
  switch (m.type) {
    case "tools.discovered": {
      const report = toReport(m);
      return report ? { type: "discovered", report } : null;
    }
    case "tools.secrets_stored": {
      if (typeof m.requestId !== "string" || m.requestId === "" || !Array.isArray(m.results)) {
        return null;
      }
      return {
        type: "secrets_stored",
        requestId: m.requestId,
        results: m.results
          .slice(0, MAX_STORED_SECRETS_ENTRIES)
          .map(toResult)
          .filter((result): result is SecretsStoreResult => result !== null),
      };
    }
    case "error":
      // Une erreur rattachée à une demande (le rangement des secrets) : le message n'est jamais relayé.
      return typeof m.requestId === "string" && m.requestId !== ""
        ? { type: "secrets_error", requestId: m.requestId }
        : null;
    default:
      return null;
  }
}

/**
 * Couche anti-corruption : la découverte des outils installés dans Claude, vue à travers le canal
 * vers le bridge (`tools.discover` → `tools.discovered`, `tools.store_secrets` →
 * `tools.secrets_stored`). Le bridge n'envoie que des références sans secret, et aucune valeur ne
 * remonte : le rangement est une demande, le bridge relit sa source.
 */
export class BridgeToolDiscovery implements ToolDiscoveryBridge {
  constructor(private readonly channel: ChannelLike) {}

  discover(): boolean {
    return this.channel.post({ type: "tools.discover" });
  }

  storeSecrets(requestId: string, entries: readonly SecretsToStore[]): boolean {
    return this.channel.post({
      type: "tools.store_secrets",
      requestId,
      entries: entries
        .slice(0, MAX_STORED_SECRETS_ENTRIES)
        .map(({ entryId, toolId }) => ({ entryId, toolId })),
    });
  }

  subscribe(listener: (notice: DiscoveryNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      // Un message rejoué est ancien : jamais une liste fraîche.
      if (signal.replayed) return;
      const notice = toNotice(signal.message);
      if (notice) listener(notice);
    });
  }
}
