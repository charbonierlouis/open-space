import {
  DISCOVERY_ENTRY_ID_PATTERN,
  DISCOVERY_REFUSALS,
  DISCOVERY_SOURCE_STATES,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_TOOL_ID_LENGTH,
  TOOL_DISCOVERY_SOURCES,
  TOOL_ID_PATTERN,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
} from "@open-space/shared/domain";
import type { DiscoveryNotice, ToolDiscoveryBridge } from "../application/tool-discovery-bridge";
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
  const source: ToolDiscoverySource = value.source;
  return { source };
}

function toSourceReport(value: unknown): ImportSourceReport | null {
  if (!isObject(value)) return null;
  if (!isOneOf(value.source, TOOL_DISCOVERY_SOURCES)) return null;
  if (!isOneOf(value.state, DISCOVERY_SOURCE_STATES)) return null;
  const state: DiscoverySourceState = value.state;
  return { source: value.source, state };
}

/** Référence de plugin recopiée champ par champ : une liste fermée, rien d'autre ne peut suivre. */
function toToolRef(value: unknown): ToolRef | null {
  if (!isObject(value)) return null;
  const { id, kind, name } = value;
  if (typeof id !== "string" || id.length > MAX_TOOL_ID_LENGTH || !TOOL_ID_PATTERN.test(id)) {
    return null;
  }
  if (kind !== "plugin") return null;
  if (typeof name !== "string" || name === "") return null;
  return { id, kind, name, ...(typeof value.path === "string" && { path: value.path }) };
}

function toEntry(value: unknown): ImportEntry | null {
  if (!isObject(value)) return null;
  const { entryId, origins, importable } = value;
  if (typeof entryId !== "string" || !DISCOVERY_ENTRY_ID_PATTERN.test(entryId)) return null;
  if (!Array.isArray(origins)) return null;
  const mapped = origins
    .slice(0, MAX_DISCOVERY_SOURCE_REPORTS)
    .map(toOrigin)
    .filter((origin): origin is ImportOrigin => origin !== null);
  if (mapped.length === 0) return null;
  const plugin = text(value.plugin, 80);
  const pluginVersion = text(value.pluginVersion, 64);
  const base = {
    entryId,
    origins: mapped,
    ...(plugin !== undefined && { plugin }),
    ...(pluginVersion !== undefined && { pluginVersion }),
  };
  if (importable === true) {
    const tool = toToolRef(value.tool);
    return tool ? { ...base, importable: true, tool } : null;
  }
  if (importable !== false) return null;
  if (!isOneOf(value.refusal, DISCOVERY_REFUSALS)) return null;
  if (value.kind !== "plugin") return null;
  if (typeof value.name !== "string" || value.name === "") return null;
  const refusal: DiscoveryRefusal = value.refusal;
  return { ...base, importable: false, refusal, kind: value.kind, name: value.name };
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

/**
 * Couche anti-corruption : la découverte des plugins installés dans Claude Code, vue à travers le canal
 * vers le bridge (`tools.discover` → `tools.discovered`). Le bridge n'envoie que des références de
 * plugin relatives à son dossier des plugins ; tout est recopié champ par champ. Depuis #290, plus
 * aucun secret ni connecteur : ces derniers viennent de Claude Code (`connectors.list`).
 */
export class BridgeToolDiscovery implements ToolDiscoveryBridge {
  constructor(private readonly channel: ChannelLike) {}

  discover(): boolean {
    return this.channel.post({ type: "tools.discover" });
  }

  subscribe(listener: (notice: DiscoveryNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      // Un message rejoué est ancien : jamais une liste fraîche.
      if (signal.replayed || signal.message.type !== "tools.discovered") return;
      const report = toReport(signal.message);
      if (report) listener({ type: "discovered", report });
    });
  }
}
