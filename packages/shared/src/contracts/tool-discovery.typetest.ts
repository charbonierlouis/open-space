/**
 * Tests de types de la découverte des outils installés dans Claude (#148, protocole v16), réduite
 * aux plugins par #290 (v27) : `tools.discover` → `tools.discovered`, vocabulaire et bornes du shared
 * kernel. Les connecteurs viennent désormais de Claude Code (`connectors.list`) : ni connecteur
 * découvert, ni secret compté, ni `tools.store_secrets`. Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error` inutile
 * est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est exporté
 * par aucun point d'entrée.
 */
import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  DISCOVERY_ENTRY_ID_PATTERN,
  DISCOVERY_REFUSALS,
  DISCOVERY_SOURCE_STATES,
  MAX_DISCOVERED_TOOL_ORIGINS,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_PLUGIN_VERSION_LENGTH,
  PARENT_PATH_SEGMENT,
  TOOL_DISCOVERY_SOURCES,
  TOOL_PATH_SEPARATOR,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
} from "../domain";
import type { PROTOCOL_VERSION, TOOL_DISCOVERY_PROTOCOL_VERSION } from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  DiscoveredTool,
  DiscoveredToolOrigin,
  DiscoveredToolRef,
  DiscoverySourceReport,
  SessionToolRef,
} from "./protocol";
import type { TOOL_DISCOVERY_PROTOCOL_VERSION as CONTRACT_TOOL_DISCOVERY_PROTOCOL_VERSION } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ToolsDiscover = Extract<AppCommand, { type: "tools.discover" }>;
type ToolsDiscovered = Extract<BridgeEvent, { type: "tools.discovered" }>;
type ImportableEntry = Extract<DiscoveredTool, { importable: true }>;
type RefusedEntry = Extract<DiscoveredTool, { importable: false }>;

export type ToolDiscoveryContractTypeTests = [
  // Protocole v16 ou plus : ajout négocié (minimum relevé à v27 par #290).
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof TOOL_DISCOVERY_PROTOCOL_VERSION, 16>>,
  Expect<Equal<typeof CONTRACT_TOOL_DISCOVERY_PROTOCOL_VERSION, 16>>,
  // Une commande et une réponse de la découverte au préfixe `tools.`, plus `tools.check` (#117).
  Expect<Equal<Extract<AppCommandType, `tools.${string}`>, "tools.check" | "tools.discover">>,
  Expect<Equal<Extract<BridgeEventType, `tools.${string}`>, "tools.checked" | "tools.discovered">>,
  // Langage ubiquitaire : une seule source (le registre des plugins installés), états, motifs.
  Expect<Equal<ToolDiscoverySource, "claude_code_plugins">>,
  Expect<Equal<(typeof TOOL_DISCOVERY_SOURCES)[number], ToolDiscoverySource>>,
  Expect<Equal<DiscoverySourceState, "ok" | "absent" | "unreadable" | "invalid" | "too_large">>,
  Expect<Equal<(typeof DISCOVERY_SOURCE_STATES)[number], DiscoverySourceState>>,
  Expect<Equal<DiscoveryRefusal, "outside_plugins_root" | "too_long" | "invalid_entry">>,
  Expect<Equal<(typeof DISCOVERY_REFUSALS)[number], DiscoveryRefusal>>,
  // `tools.discover` : sans paramètre.
  Expect<Equal<keyof ToolsDiscover, "type">>,
  // `tools.discovered` : états des sources, entrées, drapeau de troncature.
  Expect<Equal<keyof ToolsDiscovered, "type" | "sources" | "entries" | "truncated">>,
  Expect<Equal<ToolsDiscovered["sources"], DiscoverySourceReport[]>>,
  Expect<Equal<ToolsDiscovered["entries"], DiscoveredTool[]>>,
  Expect<Equal<keyof DiscoverySourceReport, "source" | "state">>,
  Expect<Equal<keyof DiscoveredToolOrigin, "source">>,
  // Une entrée importable porte une référence de plugin du protocole existant (#117).
  Expect<Equal<DiscoveredToolRef, Extract<SessionToolRef, { kind: "plugin" }>>>,
  Expect<
    Equal<
      keyof ImportableEntry,
      "entryId" | "origins" | "importable" | "tool" | "plugin" | "pluginVersion"
    >
  >,
  Expect<Equal<typeof MAX_DISCOVERED_TOOL_ORIGINS, 32>>,
  Expect<Equal<ImportableEntry["tool"], DiscoveredToolRef>>,
  // Une entrée refusée ne porte pas de chemin : seulement son nom et son motif.
  Expect<
    Equal<
      keyof RefusedEntry,
      | "entryId"
      | "origins"
      | "importable"
      | "refusal"
      | "kind"
      | "name"
      | "plugin"
      | "pluginVersion"
    >
  >,
  Expect<Equal<RefusedEntry["kind"], "plugin">>,
  Expect<Equal<RefusedEntry["refusal"], DiscoveryRefusal>>,
];

export const toolDiscoveryContractValues = {
  discover: { type: "tools.discover" } satisfies AppCommand,
  discovered: {
    type: "tools.discovered",
    sources: [{ source: "claude_code_plugins", state: "ok" }],
    entries: [
      {
        entryId: "Xk3_9aQ-pL2mN8vR4tY6wZ",
        origins: [{ source: "claude_code_plugins" }],
        importable: true,
        tool: { kind: "plugin", id: "revue", name: "revue", path: "cache/officiel/revue/1.0.0" },
        plugin: "revue@officiel",
        pluginVersion: "1.0.0",
      },
      {
        entryId: "d9",
        origins: [{ source: "claude_code_plugins" }],
        importable: false,
        refusal: "outside_plugins_root",
        kind: "plugin",
        name: "commit-commands",
        plugin: "commit-commands@claude-code-plugins",
        pluginVersion: "1.0.0",
      },
    ],
    truncated: false,
  } satisfies BridgeEvent,
  sources: TOOL_DISCOVERY_SOURCES satisfies readonly ToolDiscoverySource[],
  states: DISCOVERY_SOURCE_STATES satisfies readonly DiscoverySourceState[],
  refusals: DISCOVERY_REFUSALS satisfies readonly DiscoveryRefusal[],
  patterns: [
    DISCOVERY_ENTRY_ID_PATTERN,
    ABSOLUTE_TOOL_PATH_PATTERN,
    TOOL_PATH_SEPARATOR,
  ] satisfies RegExp[],
  parentSegment: PARENT_PATH_SEGMENT satisfies "..",
  bounds: [
    MAX_DISCOVERED_TOOLS,
    MAX_DISCOVERY_SOURCE_REPORTS,
    MAX_DISCOVERED_TOOL_ORIGINS,
    MAX_PLUGIN_VERSION_LENGTH,
  ] satisfies number[],
  // Les origines d'une entrée tiennent dans les états de source possibles.
  originsFitReports: (MAX_DISCOVERED_TOOL_ORIGINS <=
    MAX_DISCOVERY_SOURCE_REPORTS) satisfies boolean,
};

export const discoverWithPath: AppCommand = {
  type: "tools.discover",
  // @ts-expect-error `tools.discover` n'a aucun paramètre : le site ne désigne aucun fichier
  path: "/home/u/.claude.json",
};

export const connectorEntry: BridgeEvent = {
  type: "tools.discovered",
  sources: [],
  entries: [
    {
      entryId: "a",
      origins: [{ source: "claude_code_plugins" }],
      importable: true,
      tool: {
        // @ts-expect-error plus de connecteur découvert (#290) : Claude Code les fournit
        kind: "connector",
        id: "x",
        name: "x",
        transport: "http",
        url: "https://x.example/mcp",
      },
    },
  ],
  truncated: false,
};

export const browserEntry: BridgeEvent = {
  type: "tools.discovered",
  sources: [],
  entries: [
    {
      entryId: "a",
      origins: [{ source: "claude_code_plugins" }],
      importable: true,
      // @ts-expect-error le navigateur ne se découvre pas
      tool: { kind: "browser", id: "browser", name: "Navigateur" },
    },
  ],
  truncated: false,
};

export const userSource: BridgeEvent = {
  type: "tools.discovered",
  // @ts-expect-error la configuration MCP de Claude Code n'est plus une source (#290)
  sources: [{ source: "claude_code_user", state: "ok" }],
  entries: [],
  truncated: false,
};

export const secretCount: BridgeEvent = {
  type: "tools.discovered",
  sources: [],
  entries: [
    {
      entryId: "a",
      origins: [{ source: "claude_code_plugins" }],
      importable: true,
      tool: { kind: "plugin", id: "x", name: "x", path: "x" },
      // @ts-expect-error plus de secret compté : un plugin n'en a pas (#290)
      secretCount: 0,
    },
  ],
  truncated: false,
};
