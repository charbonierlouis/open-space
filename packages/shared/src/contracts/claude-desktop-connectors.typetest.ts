/**
 * Tests de types de l'import des connecteurs de Claude Desktop (#358, protocole v29) : deux
 * commandes (`connectors.discover_claude_desktop`, `connector.import`) et trois événements
 * (`connectors.claude_desktop_discovered`, `connector.imported`, `connector.import_failed`).
 * Aucun secret, nom de variable, argument, chemin complet ni empreinte ne transite. Vérifiés par le
 * compilateur (`tsc --noEmit`). Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  CLAUDE_DESKTOP_CONNECTOR_REFUSALS,
  CLAUDE_DESKTOP_CONNECTOR_TRANSPORTS,
  CLAUDE_DESKTOP_ENTRY_ID_PATTERN,
  CLAUDE_DESKTOP_IMPORT_FAILURE_REASONS,
  CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  CLAUDE_DESKTOP_SOURCE_STATES,
  ClaudeDesktopConnectorEntry,
  ClaudeDesktopConnectorRefusal,
  ClaudeDesktopConnectorTransport,
  ClaudeDesktopImportFailureReason,
  ClaudeDesktopSourceState,
  MAX_CLAUDE_DESKTOP_CONNECTORS,
  MAX_CLAUDE_DESKTOP_SECRET_COUNT,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "../domain";
import type { CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION as CONTRACT_CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION } from "./protocol";
import {
  APP_COMMAND_TYPES,
  BRIDGE_EVENT_TYPES,
  type AppCommand,
  type AppCommandType,
  type BridgeEvent,
  type BridgeEventType,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type Discover = Extract<AppCommand, { type: "connectors.discover_claude_desktop" }>;
type Import = Extract<AppCommand, { type: "connector.import" }>;
type Discovered = Extract<BridgeEvent, { type: "connectors.claude_desktop_discovered" }>;
type DiscoveredOk = Extract<Discovered, { state: "ok" }>;
type DiscoveredOther = Exclude<Discovered, { state: "ok" }>;
type Imported = Extract<BridgeEvent, { type: "connector.imported" }>;
type ImportFailed = Extract<BridgeEvent, { type: "connector.import_failed" }>;
type StdioEntry = Extract<ClaudeDesktopConnectorEntry, { transport: "stdio" }>;
type RemoteEntry = Extract<ClaudeDesktopConnectorEntry, { transport: "http" | "sse" }>;
type OtherEntry = Extract<ClaudeDesktopConnectorEntry, { transport: "other" }>;
/** Toutes les clés présentes dans au moins un membre de l'union. */
type KeysOfUnion<T> = T extends unknown ? keyof T : never;

export type ClaudeDesktopConnectorsTypeTests = [
  Expect<Equal<typeof PROTOCOL_VERSION, 29>>,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 27>>,
  Expect<Equal<typeof CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION, 29>>,
  Expect<Equal<typeof CONTRACT_CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION, 29>>,
  Expect<Equal<typeof MAX_CLAUDE_DESKTOP_CONNECTORS, 200>>,
  Expect<Equal<typeof MAX_CLAUDE_DESKTOP_SECRET_COUNT, 99>>,
  Expect<Equal<typeof CLAUDE_DESKTOP_ENTRY_ID_PATTERN, RegExp>>,
  // Listes fermées, dans les unions.
  Expect<
    Equal<
      ClaudeDesktopSourceState,
      "ok" | "absent" | "unreadable" | "invalid" | "too_large" | "unsupported_platform"
    >
  >,
  Expect<Equal<ClaudeDesktopConnectorTransport, "stdio" | "http" | "sse" | "other">>,
  Expect<
    Equal<
      ClaudeDesktopConnectorRefusal,
      | "already_in_claude_code"
      | "duplicate_name"
      | "unsupported_transport"
      | "invalid_name"
      | "invalid_command"
      | "invalid_url"
    >
  >,
  Expect<
    Equal<
      ClaudeDesktopImportFailureReason,
      | "unknown_entry"
      | "changed"
      | "not_importable"
      | "program_not_found"
      | "already_exists"
      | "declined"
      | "no_local_approval"
      | "binary_not_found"
      | "timeout"
      | "failed"
    >
  >,
  Expect<Equal<(typeof CLAUDE_DESKTOP_SOURCE_STATES)[number], ClaudeDesktopSourceState>>,
  Expect<
    Equal<(typeof CLAUDE_DESKTOP_CONNECTOR_TRANSPORTS)[number], ClaudeDesktopConnectorTransport>
  >,
  Expect<Equal<(typeof CLAUDE_DESKTOP_CONNECTOR_REFUSALS)[number], ClaudeDesktopConnectorRefusal>>,
  Expect<
    Equal<(typeof CLAUDE_DESKTOP_IMPORT_FAILURE_REASONS)[number], ClaudeDesktopImportFailureReason>
  >,
  // Commandes : le site ne désigne qu'un identifiant opaque.
  Expect<Equal<keyof Discover, "type">>,
  Expect<Equal<keyof Import, "type" | "requestId" | "entryId">>,
  Expect<Equal<Import["entryId"], string>>,
  // Événements.
  Expect<Equal<keyof DiscoveredOk, "type" | "state" | "entries" | "truncated">>,
  Expect<Equal<DiscoveredOk["entries"], ClaudeDesktopConnectorEntry[]>>,
  Expect<Equal<keyof DiscoveredOther, "type" | "state">>,
  Expect<Equal<DiscoveredOther["state"], Exclude<ClaudeDesktopSourceState, "ok">>>,
  Expect<Equal<keyof Imported, "type" | "requestId" | "name">>,
  Expect<Equal<keyof ImportFailed, "type" | "requestId" | "reason">>,
  Expect<Equal<ImportFailed["reason"], ClaudeDesktopImportFailureReason>>,
  // Entrée d'import : jamais de secret, d'argument, de chemin complet ni d'empreinte.
  Expect<
    Equal<
      KeysOfUnion<ClaudeDesktopConnectorEntry>,
      | "entryId"
      | "sourceName"
      | "secretCount"
      | "transport"
      | "program"
      | "url"
      | "importable"
      | "name"
      | "refusal"
    >
  >,
  Expect<Equal<StdioEntry["program"], string | undefined>>,
  Expect<Equal<RemoteEntry["url"], string | undefined>>,
  Expect<Equal<OtherEntry["importable"], false>>,
  Expect<Equal<OtherEntry["refusal"], "unsupported_transport">>,
  Expect<Equal<ClaudeDesktopConnectorEntry["secretCount"], number>>,
  // Noms de messages.
  Expect<
    Equal<
      Extract<AppCommandType, `${string}claude_desktop${string}` | "connector.import">,
      "connectors.discover_claude_desktop" | "connector.import"
    >
  >,
  Expect<
    Equal<
      Extract<
        BridgeEventType,
        `${string}claude_desktop${string}` | "connector.imported" | "connector.import_failed"
      >,
      "connectors.claude_desktop_discovered" | "connector.imported" | "connector.import_failed"
    >
  >,
];

// Un type d'entrée « other » n'est jamais importable.
// @ts-expect-error `other` est toujours refusé
export const importableOther: OtherEntry = {
  entryId: "a",
  sourceName: "x",
  secretCount: 0,
  transport: "other",
  importable: true,
  name: "x",
};

/** Listes exhaustives : chaque type de message figure dans les tableaux de types. */
export type ClaudeDesktopConnectorsTableTests = [
  Expect<
    Equal<
      Extract<
        (typeof APP_COMMAND_TYPES)[number],
        "connectors.discover_claude_desktop" | "connector.import"
      >,
      "connectors.discover_claude_desktop" | "connector.import"
    >
  >,
  Expect<
    Equal<
      Extract<
        (typeof BRIDGE_EVENT_TYPES)[number],
        "connectors.claude_desktop_discovered" | "connector.imported" | "connector.import_failed"
      >,
      "connectors.claude_desktop_discovered" | "connector.imported" | "connector.import_failed"
    >
  >,
];
