/**
 * Tests de types de la découverte des outils installés dans Claude (#148, protocole v16) :
 * `tools.discover` → `tools.discovered`, `tools.store_secrets` → `tools.secrets_stored`, vocabulaire
 * et bornes du shared kernel. Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`,
 * qui lance `tsc --noEmit`). Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme
 * interdite doit bien être refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  DISCOVERY_ENTRY_ID_PATTERN,
  DISCOVERY_ENTRY_TTL_MS,
  DISCOVERY_REFUSALS,
  DISCOVERY_SOURCE_STATES,
  MAX_COMPANY_TOOLS,
  MAX_DISCOVERED_SECRET_COUNT,
  MAX_DISCOVERED_TOOL_ORIGINS,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_PLUGIN_VERSION_LENGTH,
  MAX_STORED_SECRETS_ENTRIES,
  PARENT_PATH_SEGMENT,
  TOOL_DISCOVERY_SOURCES,
  TOOL_PATH_SEPARATOR,
  TOOL_SECRETS_OUTCOMES,
  TOOL_SECRETS_REQUEST_ID_PATTERN,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
  type ToolSecretsOutcome,
  type ToolTransport,
} from "../domain";
import type {
  CLAUDE_USAGE_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  REACT_COMPONENT_PROTOCOL_VERSION,
  TOOL_DISCOVERY_PROTOCOL_VERSION,
} from "../domain";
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
  ToolSecretsImport,
  ToolSecretsResult,
} from "./protocol";
import type { TOOL_DISCOVERY_PROTOCOL_VERSION as CONTRACT_TOOL_DISCOVERY_PROTOCOL_VERSION } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ToolsDiscover = Extract<AppCommand, { type: "tools.discover" }>;
type ToolsDiscovered = Extract<BridgeEvent, { type: "tools.discovered" }>;
type StoreSecrets = Extract<AppCommand, { type: "tools.store_secrets" }>;
type SecretsStored = Extract<BridgeEvent, { type: "tools.secrets_stored" }>;
type ImportableEntry = Extract<DiscoveredTool, { importable: true }>;
type RefusedEntry = Extract<DiscoveredTool, { importable: false }>;

export type ToolDiscoveryContractTypeTests = [
  // Protocole v16 ou plus : ajout pur, négocié ; plage ouverte dès v12.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof TOOL_DISCOVERY_PROTOCOL_VERSION, 16>>,
  Expect<Equal<typeof CONTRACT_TOOL_DISCOVERY_PROTOCOL_VERSION, 16>>,
  Expect<Equal<typeof REACT_COMPONENT_PROTOCOL_VERSION, 15>>,
  Expect<Equal<typeof CLAUDE_USAGE_PROTOCOL_VERSION, 14>>,
  // Deux commandes et deux réponses de la découverte au préfixe `tools.`, plus `tools.check` (#117)
  // et la sonde d'adresse (#192).
  Expect<
    Equal<
      Extract<AppCommandType, `tools.${string}`>,
      "tools.check" | "tools.discover" | "tools.store_secrets" | "tools.probe"
    >
  >,
  Expect<
    Equal<
      Extract<BridgeEventType, `tools.${string}`>,
      "tools.checked" | "tools.discovered" | "tools.secrets_stored" | "tools.probed"
    >
  >,
  // Langage ubiquitaire : sources, états, motifs de refus, issues du rangement.
  Expect<
    Equal<
      ToolDiscoverySource,
      "claude_code_user" | "claude_code_project" | "claude_code_plugins" | "claude_desktop"
    >
  >,
  Expect<Equal<(typeof TOOL_DISCOVERY_SOURCES)[number], ToolDiscoverySource>>,
  Expect<Equal<DiscoverySourceState, "ok" | "absent" | "unreadable" | "invalid" | "too_large">>,
  Expect<Equal<(typeof DISCOVERY_SOURCE_STATES)[number], DiscoverySourceState>>,
  Expect<
    Equal<
      DiscoveryRefusal,
      | "unsupported_transport"
      | "headers_helper"
      | "secret_in_args"
      | "shell_metacharacter"
      | "unsupported_argument"
      | "unsupported_program"
      | "invalid_url"
      | "outside_plugins_root"
      | "too_long"
      | "invalid_entry"
    >
  >,
  Expect<Equal<(typeof DISCOVERY_REFUSALS)[number], DiscoveryRefusal>>,
  Expect<
    Equal<
      ToolSecretsOutcome,
      | "stored"
      | "no_secrets"
      | "unknown_entry"
      | "expired"
      | "source_changed"
      | "not_importable"
      | "invalid_tool_id"
      | "failed"
    >
  >,
  Expect<Equal<(typeof TOOL_SECRETS_OUTCOMES)[number], ToolSecretsOutcome>>,
  // `tools.discover` : sans paramètre.
  Expect<Equal<keyof ToolsDiscover, "type">>,
  // `tools.discovered` : états des sources, entrées, drapeau de troncature.
  Expect<Equal<keyof ToolsDiscovered, "type" | "sources" | "entries" | "truncated">>,
  Expect<Equal<ToolsDiscovered["sources"], DiscoverySourceReport[]>>,
  Expect<Equal<ToolsDiscovered["entries"], DiscoveredTool[]>>,
  Expect<Equal<keyof DiscoverySourceReport, "source" | "state" | "project">>,
  Expect<Equal<DiscoverySourceReport["project"], string | undefined>>,
  Expect<Equal<keyof DiscoveredToolOrigin, "source" | "project">>,
  // Une entrée importable porte une référence d'outil du protocole existant (#117), jamais le navigateur.
  Expect<Equal<DiscoveredToolRef, Exclude<SessionToolRef, { kind: "browser" }>>>,
  Expect<
    Equal<
      keyof ImportableEntry,
      | "entryId"
      | "origins"
      | "secretCount"
      | "storableSecretCount"
      | "importable"
      | "tool"
      | "plugin"
      | "pluginVersion"
    >
  >,
  // Secrets que `tools.store_secrets` peut réellement ranger : obligatoire, un nombre.
  Expect<Equal<ImportableEntry["storableSecretCount"], number>>,
  Expect<Equal<RefusedEntry["storableSecretCount"], number>>,
  // Origines d'une entrée : borne dédiée.
  Expect<Equal<typeof MAX_DISCOVERED_TOOL_ORIGINS, 32>>,
  Expect<Equal<ImportableEntry["tool"], DiscoveredToolRef>>,
  // Une entrée refusée ne porte ni commande, ni URL, ni chemin : seulement son nom et son motif.
  Expect<
    Equal<
      keyof RefusedEntry,
      | "entryId"
      | "origins"
      | "secretCount"
      | "storableSecretCount"
      | "importable"
      | "refusal"
      | "kind"
      | "name"
      | "transport"
      | "plugin"
      | "pluginVersion"
    >
  >,
  Expect<Equal<RefusedEntry["kind"], "connector" | "plugin">>,
  Expect<Equal<RefusedEntry["refusal"], DiscoveryRefusal>>,
  Expect<Equal<RefusedEntry["transport"], ToolTransport | undefined>>,
  // Rangement des secrets : couples entrée → outil, issue par entrée, jamais de valeur.
  Expect<Equal<keyof StoreSecrets, "type" | "requestId" | "entries">>,
  Expect<Equal<StoreSecrets["entries"], ToolSecretsImport[]>>,
  Expect<Equal<keyof ToolSecretsImport, "entryId" | "toolId">>,
  Expect<Equal<keyof SecretsStored, "type" | "requestId" | "results">>,
  Expect<Equal<keyof ToolSecretsResult, "entryId" | "toolId" | "outcome">>,
  Expect<Equal<ToolSecretsResult["outcome"], ToolSecretsOutcome>>,
];

export const toolDiscoveryContractValues = {
  discover: { type: "tools.discover" } satisfies AppCommand,
  discovered: {
    type: "tools.discovered",
    sources: [
      { source: "claude_code_user", state: "ok" },
      { source: "claude_code_project", state: "ok" },
      { source: "claude_code_project", state: "invalid", project: "site-vitrine" },
      { source: "claude_code_plugins", state: "absent" },
      { source: "claude_desktop", state: "absent" },
    ],
    entries: [
      {
        entryId: "Xk3_9aQ-pL2mN8vR4tY6wZ",
        origins: [{ source: "claude_code_user" }, { source: "claude_desktop" }],
        secretCount: 1,
        storableSecretCount: 1,
        importable: true,
        tool: {
          kind: "connector",
          id: "github",
          name: "github",
          transport: "stdio",
          command: "npx -y @modelcontextprotocol/server-github",
        },
      },
      {
        entryId: "b7",
        origins: [{ source: "claude_code_project", project: "site-vitrine" }],
        secretCount: 2,
        storableSecretCount: 1,
        importable: true,
        tool: {
          kind: "connector",
          id: "linear",
          name: "Linear",
          transport: "http",
          url: "https://mcp.linear.app/mcp",
        },
      },
      {
        entryId: "c8",
        origins: [{ source: "claude_code_user" }],
        secretCount: 0,
        storableSecretCount: 0,
        importable: false,
        refusal: "secret_in_args",
        kind: "connector",
        name: "postgres",
        transport: "stdio",
      },
      {
        entryId: "d9",
        origins: [{ source: "claude_code_plugins" }],
        secretCount: 0,
        storableSecretCount: 0,
        importable: false,
        refusal: "outside_plugins_root",
        kind: "plugin",
        name: "commit-commands",
        plugin: "commit-commands@claude-code-plugins",
        pluginVersion: "1.0.0",
      },
      {
        entryId: "e1",
        origins: [{ source: "claude_code_user" }],
        secretCount: 0,
        storableSecretCount: 0,
        importable: false,
        refusal: "unsupported_transport",
        kind: "connector",
        name: "socket",
      },
    ],
    truncated: false,
  } satisfies BridgeEvent,
  storeSecrets: {
    type: "tools.store_secrets",
    requestId: "r1",
    entries: [{ entryId: "Xk3_9aQ-pL2mN8vR4tY6wZ", toolId: "github" }],
  } satisfies AppCommand,
  secretsStored: {
    type: "tools.secrets_stored",
    requestId: "r1",
    results: [
      { entryId: "Xk3_9aQ-pL2mN8vR4tY6wZ", toolId: "github", outcome: "stored" },
      { entryId: "b7", toolId: "linear", outcome: "expired" },
    ],
  } satisfies BridgeEvent,
  sources: TOOL_DISCOVERY_SOURCES satisfies readonly ToolDiscoverySource[],
  states: DISCOVERY_SOURCE_STATES satisfies readonly DiscoverySourceState[],
  refusals: DISCOVERY_REFUSALS satisfies readonly DiscoveryRefusal[],
  outcomes: TOOL_SECRETS_OUTCOMES satisfies readonly ToolSecretsOutcome[],
  patterns: [
    DISCOVERY_ENTRY_ID_PATTERN,
    TOOL_SECRETS_REQUEST_ID_PATTERN,
    ABSOLUTE_TOOL_PATH_PATTERN,
    TOOL_PATH_SEPARATOR,
  ] satisfies RegExp[],
  parentSegment: PARENT_PATH_SEGMENT satisfies "..",
  bounds: [
    MAX_DISCOVERED_TOOLS,
    MAX_DISCOVERY_SOURCE_REPORTS,
    MAX_DISCOVERED_SECRET_COUNT,
    MAX_DISCOVERED_TOOL_ORIGINS,
    MAX_PLUGIN_VERSION_LENGTH,
    MAX_STORED_SECRETS_ENTRIES,
    DISCOVERY_ENTRY_TTL_MS,
  ] satisfies number[],
  // Les origines d'une entrée tiennent dans les états de source possibles.
  originsFitReports: (MAX_DISCOVERED_TOOL_ORIGINS <=
    MAX_DISCOVERY_SOURCE_REPORTS) satisfies boolean,
  // On ne range pas plus de secrets que d'outils dans l'entreprise.
  storeFitsCompany: (MAX_STORED_SECRETS_ENTRIES <= MAX_COMPANY_TOOLS) satisfies boolean,
};

export const toolDiscoveryCommandRejections: AppCommand[] = [
  // @ts-expect-error `tools.discover` n'a aucun paramètre : le site ne désigne aucun fichier
  { type: "tools.discover", path: "/home/u/.claude.json" },
  {
    type: "tools.store_secrets",
    requestId: "r",
    // @ts-expect-error le site ne transporte jamais de valeur secrète
    entries: [{ entryId: "a", toolId: "github", value: "ghp_xxx" }],
  },
  // @ts-expect-error `requestId` requis : les issues se rattachent à la demande
  { type: "tools.store_secrets", entries: [] },
];

export const toolDiscoveryEventRejections: BridgeEvent[] = [
  {
    type: "tools.discovered",
    sources: [],
    entries: [
      // @ts-expect-error `storableSecretCount` obligatoire : le site ne devine pas ce qui se range
      {
        entryId: "a",
        origins: [{ source: "claude_code_user" }],
        secretCount: 1,
        importable: true,
        tool: {
          kind: "connector",
          id: "x",
          name: "x",
          transport: "http",
          url: "https://x.example/mcp",
        },
      },
    ],
    truncated: false,
  },
  {
    type: "tools.discovered",
    sources: [],
    entries: [
      {
        entryId: "a",
        origins: [{ source: "claude_code_user" }],
        secretCount: 1,
        storableSecretCount: 1,
        importable: false,
        refusal: "secret_in_args",
        kind: "connector",
        name: "x",
        // @ts-expect-error une entrée refusée ne porte jamais la commande (elle contient le secret)
        command: "npx serveur --token ghp_xxx",
      },
    ],
    truncated: false,
  },
  {
    type: "tools.discovered",
    sources: [],
    entries: [
      {
        entryId: "a",
        origins: [{ source: "claude_code_user" }],
        secretCount: 0,
        storableSecretCount: 0,
        importable: true,
        // @ts-expect-error le navigateur ne se découvre pas
        tool: { kind: "browser", id: "browser", name: "Navigateur" },
      },
    ],
    truncated: false,
  },
  {
    type: "tools.discovered",
    // @ts-expect-error source hors du langage ubiquitaire (les connecteurs claude.ai ne sont pas lisibles)
    sources: [{ source: "claude_ai", state: "absent" }],
    entries: [],
    truncated: false,
  },
  {
    type: "tools.discovered",
    sources: [],
    entries: [
      {
        entryId: "a",
        origins: [{ source: "claude_code_user" }],
        secretCount: 2,
        storableSecretCount: 1,
        importable: true,
        tool: {
          kind: "connector",
          id: "x",
          name: "x",
          transport: "http",
          url: "https://x.example/mcp",
        },
        // @ts-expect-error jamais les noms des secrets, seulement leur nombre
        secretNames: ["Authorization"],
      },
    ],
    truncated: false,
  },
  {
    type: "tools.secrets_stored",
    requestId: "r",
    // @ts-expect-error issue hors du langage ubiquitaire
    results: [{ entryId: "a", toolId: "x", outcome: "leaked" }],
  },
];
