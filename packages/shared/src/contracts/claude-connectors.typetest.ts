/**
 * Tests de types des connecteurs Claude Code (#290, protocole v27) : Claude Code (CLI) devient la
 * seule source des connecteurs MCP. Commandes `connectors.list`, `connector.add`, `connector.login`,
 * `connector.remove` et leurs réponses ; retrait des formes connecteur, de l'OAuth, de la sonde, du
 * rangement des secrets et des niveaux par connecteur ; rupture assumée (`MIN_PROTOCOL_VERSION`
 * relevé). Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`, qui lance
 * `tsc --noEmit`). Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite
 * doit bien être refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  CLAUDE_CONNECTOR_ADD_FAILURE_REASONS,
  CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS,
  CLAUDE_CONNECTOR_SCOPES,
  CLAUDE_CONNECTOR_STATUSES,
  CLAUDE_CONNECTOR_TRANSPORTS,
  ClaudeConnector,
  ClaudeConnectorAddFailureReason,
  ClaudeConnectorDraft,
  ClaudeConnectorLoginFailureReason,
  ClaudeConnectorRemoveFailureReason,
  ClaudeConnectorScope,
  ClaudeConnectorStatus,
  ClaudeConnectorTransport,
  ToolKind,
  ToolLinkStatus,
} from "../domain";
import type {
  CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  CLAUDE_CONNECTOR_REQUEST_ID_PATTERN,
  MAX_CLAUDE_CONNECTORS,
  MAX_CLAUDE_CONNECTOR_NAME_LENGTH,
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  canLogInClaudeConnector,
  isClaudeConnectorName,
} from "../domain";
import type * as Domain from "../domain";
import type * as Contracts from "./protocol";
import {
  APP_COMMAND_TYPES,
  BRIDGE_EVENT_TYPES,
  type AgentSessionConfig,
  type AppCommand,
  type AppCommandType,
  type BridgeEvent,
  type BridgeEventType,
  type SessionToolRef,
} from "./protocol";
import type { CLAUDE_CONNECTORS_PROTOCOL_VERSION as CONTRACT_CLAUDE_CONNECTORS_PROTOCOL_VERSION } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
/** Toutes les clés présentes dans au moins un membre de l'union. */
type KeysOfUnion<T> = T extends unknown ? keyof T : never;

type ConnectorsList = Extract<AppCommand, { type: "connectors.list" }>;
type ConnectorAdd = Extract<AppCommand, { type: "connector.add" }>;
type ConnectorLogin = Extract<AppCommand, { type: "connector.login" }>;
type ConnectorRemove = Extract<AppCommand, { type: "connector.remove" }>;
type ConnectorsListed = Extract<BridgeEvent, { type: "connectors.listed" }>;
type ListedOk = Extract<ConnectorsListed, { state: "ok" }>;
type ListedUnavailable = Extract<ConnectorsListed, { state: "unavailable" }>;
type ConnectorAdded = Extract<BridgeEvent, { type: "connector.added" }>;
type ConnectorAddFailed = Extract<BridgeEvent, { type: "connector.add_failed" }>;
type LoginStarted = Extract<BridgeEvent, { type: "connector.login_started" }>;
type LoginFailed = Extract<BridgeEvent, { type: "connector.login_failed" }>;
type ConnectorRemoved = Extract<BridgeEvent, { type: "connector.removed" }>;
type ConnectorRemoveFailed = Extract<BridgeEvent, { type: "connector.remove_failed" }>;
type ToolLink = Extract<AppCommand, { type: "tool.link" }>;

/** Valeurs retirées du shared kernel par #290 (aucune ne doit subsister). */
type RemovedDomainValues =
  | "TOOL_LINK_METHODS"
  | "TOOL_PROBE_OUTCOMES"
  | "TOOL_PROBE_REQUEST_ID_PATTERN"
  | "MAX_TOOL_PROBES_PER_WINDOW"
  | "TOOL_PROBE_WINDOW_MS"
  | "TOOL_PROBE_DEADLINE_MS"
  | "TOOL_SECRETS_OUTCOMES"
  | "TOOL_SECRETS_REQUEST_ID_PATTERN"
  | "MAX_STORED_SECRETS_ENTRIES"
  | "MAX_DISCOVERED_SECRET_COUNT"
  | "DISCOVERY_ENTRY_TTL_MS"
  | "CONNECTOR_LEVELS"
  | "MAX_CONNECTOR_LEVELS"
  | "CONNECTOR_NEVER_MESSAGE"
  | "isConnectorLevel"
  | "connectorLevelOf"
  | "effectiveConnectorLevel"
  | "connectorIdOfTool"
  | "OAUTH_CONNECTION_PROTOCOL_VERSION"
  | "TOOL_PROBE_PROTOCOL_VERSION"
  | "CONNECTOR_LEVELS_PROTOCOL_VERSION";

export type ClaudeConnectorsContractTypeTests = [
  // Protocole v27, rupture assumée : la plage se réduit à [27, 27] (v26 réservée à l'épopée #223,
  // jamais publiée sur `main`). Un pair plus ancien est refusé proprement (`protocol_mismatch`).
  // v28 (#297) : ajout pur (autorisation automatique), le minimum reste 27.
  Expect<Equal<typeof PROTOCOL_VERSION, 32>>,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 27>>,
  Expect<Equal<typeof CLAUDE_CONNECTORS_PROTOCOL_VERSION, 27>>,
  Expect<Equal<typeof CONTRACT_CLAUDE_CONNECTORS_PROTOCOL_VERSION, 27>>,
  // Langage ubiquitaire (D1).
  Expect<Equal<ClaudeConnectorScope, "user" | "claudeai" | "managed">>,
  Expect<Equal<(typeof CLAUDE_CONNECTOR_SCOPES)[number], ClaudeConnectorScope>>,
  Expect<
    Equal<ClaudeConnectorStatus, "connected" | "needs_auth" | "failed" | "pending" | "disabled">
  >,
  Expect<Equal<(typeof CLAUDE_CONNECTOR_STATUSES)[number], ClaudeConnectorStatus>>,
  Expect<Equal<ClaudeConnectorTransport, "stdio" | "http" | "sse" | "claudeai">>,
  Expect<Equal<(typeof CLAUDE_CONNECTOR_TRANSPORTS)[number], ClaudeConnectorTransport>>,
  // Un connecteur listé : liste FERMÉE de champs, jamais d'argument de commande, d'en-tête ni de
  // variable d'environnement.
  Expect<
    Equal<
      KeysOfUnion<ClaudeConnector>,
      "name" | "scope" | "status" | "transport" | "url" | "program" | "removable" | "autoAllowed"
    >
  >,
  Expect<Equal<ClaudeConnector["scope"], ClaudeConnectorScope>>,
  Expect<Equal<ClaudeConnector["status"], ClaudeConnectorStatus>>,
  Expect<Equal<ClaudeConnector["transport"], ClaudeConnectorTransport>>,
  // Seule la portée `user` se retire depuis Open Space ; claude.ai se retire sur claude.ai.
  Expect<Equal<Extract<ClaudeConnector, { removable: true }>["scope"], "user">>,
  Expect<Equal<Extract<ClaudeConnector, { scope: "claudeai" }>["transport"], "claudeai">>,
  Expect<Equal<Extract<ClaudeConnector, { transport: "claudeai" }>["scope"], "claudeai">>,
  // Adresse seulement pour un connecteur distant, programme seulement pour une commande locale.
  Expect<Equal<Extract<ClaudeConnector, { transport: "http" | "sse" }>["url"], string | undefined>>,
  Expect<Equal<Extract<ClaudeConnector, { transport: "stdio" }>["program"], string | undefined>>,
  // Brouillon d'ajout (D4) : nom, transport, commande ou adresse ; aucun secret.
  Expect<Equal<KeysOfUnion<ClaudeConnectorDraft>, "name" | "transport" | "command" | "url">>,
  Expect<Equal<ClaudeConnectorDraft["transport"], "stdio" | "http" | "sse">>,
  // Raisons d'échec énumérées : jamais de texte libre.
  Expect<
    Equal<
      ClaudeConnectorAddFailureReason,
      | "invalid_connector"
      | "declined"
      | "no_local_approval"
      | "already_exists"
      | "binary_not_found"
      | "timeout"
      | "failed"
    >
  >,
  Expect<
    Equal<(typeof CLAUDE_CONNECTOR_ADD_FAILURE_REASONS)[number], ClaudeConnectorAddFailureReason>
  >,
  Expect<
    Equal<
      ClaudeConnectorLoginFailureReason,
      "unknown_connector" | "not_loginable" | "binary_not_found" | "no_terminal" | "failed"
    >
  >,
  Expect<
    Equal<
      (typeof CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS)[number],
      ClaudeConnectorLoginFailureReason
    >
  >,
  Expect<
    Equal<
      ClaudeConnectorRemoveFailureReason,
      | "unknown_connector"
      | "not_removable"
      | "declined"
      | "no_local_approval"
      | "binary_not_found"
      | "timeout"
      | "failed"
    >
  >,
  Expect<
    Equal<
      (typeof CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS)[number],
      ClaudeConnectorRemoveFailureReason
    >
  >,
  // Bornes et règles : des constantes et des fonctions pures, sans dépendance.
  Expect<Equal<typeof MAX_CLAUDE_CONNECTORS, 100>>,
  Expect<Equal<typeof MAX_CLAUDE_CONNECTOR_NAME_LENGTH, 100>>,
  Expect<Equal<typeof MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH, 100>>,
  Expect<Equal<typeof CLAUDE_CONNECTOR_REQUEST_ID_PATTERN, RegExp>>,
  Expect<Equal<ReturnType<typeof isClaudeConnectorName>, boolean>>,
  Expect<
    Equal<
      Parameters<typeof canLogInClaudeConnector>,
      [connector: Pick<ClaudeConnector, "status" | "transport">]
    >
  >,
  // Sept commandes et douze événements (dont l'import de Claude Desktop, v29), rien d'autre dans les espaces `connector(s).`.
  Expect<
    Equal<
      Extract<AppCommandType, `connector${string}`>,
      | "connectors.list"
      | "connectors.discover_claude_desktop"
      | "connector.import"
      | "connector.add"
      | "connector.login"
      | "connector.remove"
      | "connector.trust"
    >
  >,
  Expect<
    Equal<
      Extract<BridgeEventType, `connector${string}`>,
      | "connectors.listed"
      | "connector.added"
      | "connector.add_failed"
      | "connector.login_started"
      | "connector.login_failed"
      | "connector.removed"
      | "connector.remove_failed"
      | "connector.trusted"
      | "connector.trust_failed"
      | "connectors.claude_desktop_discovered"
      | "connector.imported"
      | "connector.import_failed"
    >
  >,
  // Autorisation automatique (#297) : un nom, un booléen ; refus énumérés, jamais un texte.
  Expect<Equal<Extract<AppCommand, { type: "connector.trust" }>["trusted"], boolean>>,
  Expect<
    Equal<keyof Extract<AppCommand, { type: "connector.trust" }>, "type" | "name" | "trusted">
  >,
  Expect<
    Equal<
      Extract<BridgeEvent, { type: "connector.trust_failed" }>["reason"],
      "not_found" | "consent_refused" | "not_allowed" | "failed"
    >
  >,
  Expect<Equal<ClaudeConnector["autoAllowed"], boolean | undefined>>,
  // Commandes : le site ne désigne qu'un nom (de la dernière liste) ou un brouillon sans secret.
  Expect<Equal<keyof ConnectorsList, "type" | "refresh">>,
  Expect<Equal<ConnectorsList["refresh"], true | undefined>>,
  Expect<Equal<keyof ConnectorAdd, "type" | "requestId" | "connector">>,
  Expect<Equal<ConnectorAdd["connector"], ClaudeConnectorDraft>>,
  Expect<Equal<keyof ConnectorLogin, "type" | "name">>,
  Expect<Equal<keyof ConnectorRemove, "type" | "requestId" | "name">>,
  // Liste : connecteurs bornés, ou « indisponible » sans rien d'autre.
  Expect<Equal<keyof ListedOk, "type" | "state" | "connectors" | "truncated">>,
  Expect<Equal<ListedOk["connectors"], ClaudeConnector[]>>,
  Expect<Equal<keyof ListedUnavailable, "type" | "state">>,
  // Réponses : nom ou raison énumérée, jamais la sortie de la CLI.
  Expect<Equal<keyof ConnectorAdded, "type" | "requestId" | "name">>,
  Expect<Equal<keyof ConnectorAddFailed, "type" | "requestId" | "reason">>,
  Expect<Equal<ConnectorAddFailed["reason"], ClaudeConnectorAddFailureReason>>,
  Expect<Equal<keyof LoginStarted, "type" | "name">>,
  Expect<Equal<keyof LoginFailed, "type" | "name" | "reason">>,
  Expect<Equal<LoginFailed["reason"], ClaudeConnectorLoginFailureReason>>,
  Expect<Equal<keyof ConnectorRemoved, "type" | "requestId" | "name">>,
  Expect<Equal<keyof ConnectorRemoveFailed, "type" | "requestId" | "reason">>,
  Expect<Equal<ConnectorRemoveFailed["reason"], ClaudeConnectorRemoveFailureReason>>,
  // Retraits (#290) : plus de connecteur dans les outils de session, plus de méthode de liaison,
  // ni sonde, ni rangement de secrets, ni niveaux par connecteur.
  Expect<Equal<ToolKind, "plugin" | "browser">>,
  Expect<Equal<SessionToolRef["kind"], "plugin" | "browser">>,
  Expect<Equal<keyof ToolLink, "type" | "tool">>,
  Expect<Equal<Extract<ToolLinkStatus, "connecting" | "expired">, never>>,
  Expect<Equal<Extract<keyof AgentSessionConfig, "connectorLevels">, never>>,
  Expect<Equal<Extract<keyof Domain.Agent, "connectorLevels">, never>>,
  Expect<
    Equal<Extract<AppCommandType, "tools.store_secrets" | "tools.probe" | "tool.link">, "tool.link">
  >,
  Expect<Equal<Extract<BridgeEventType, "tools.secrets_stored" | "tools.probed">, never>>,
  Expect<Equal<Extract<keyof typeof Domain, RemovedDomainValues>, never>>,
  Expect<Equal<Extract<keyof typeof Contracts, RemovedDomainValues>, never>>,
];

const connectors = [
  {
    name: "figma",
    scope: "user",
    removable: true,
    status: "needs_auth",
    transport: "http",
    url: "https://mcp.figma.com/mcp",
  },
  {
    name: "github",
    scope: "user",
    removable: true,
    status: "connected",
    transport: "stdio",
    program: "npx",
  },
  {
    name: "claude.ai Figma",
    scope: "claudeai",
    removable: false,
    status: "connected",
    transport: "claudeai",
  },
  {
    name: "intranet",
    scope: "managed",
    removable: false,
    status: "failed",
    transport: "sse",
  },
] satisfies ClaudeConnector[];

export const claudeConnectorsContractValues = {
  commandTypes:
    APP_COMMAND_TYPES.includes("connectors.list") &&
    APP_COMMAND_TYPES.includes("connector.add") &&
    APP_COMMAND_TYPES.includes("connector.login") &&
    APP_COMMAND_TYPES.includes("connector.remove"),
  eventTypes:
    BRIDGE_EVENT_TYPES.includes("connectors.listed") &&
    BRIDGE_EVENT_TYPES.includes("connector.added") &&
    BRIDGE_EVENT_TYPES.includes("connector.add_failed") &&
    BRIDGE_EVENT_TYPES.includes("connector.login_started") &&
    BRIDGE_EVENT_TYPES.includes("connector.login_failed") &&
    BRIDGE_EVENT_TYPES.includes("connector.removed") &&
    BRIDGE_EVENT_TYPES.includes("connector.remove_failed"),
  list: { type: "connectors.list" } satisfies AppCommand,
  refresh: { type: "connectors.list", refresh: true } satisfies AppCommand,
  addRemote: {
    type: "connector.add",
    requestId: "r1",
    connector: { name: "notion", transport: "http", url: "https://mcp.notion.com/mcp" },
  } satisfies AppCommand,
  addLocal: {
    type: "connector.add",
    requestId: "r2",
    connector: {
      name: "github",
      transport: "stdio",
      command: "npx -y @modelcontextprotocol/server-github",
    },
  } satisfies AppCommand,
  login: { type: "connector.login", name: "claude.ai Figma" } satisfies AppCommand,
  remove: { type: "connector.remove", requestId: "r3", name: "figma" } satisfies AppCommand,
  listed: {
    type: "connectors.listed",
    state: "ok",
    connectors,
    truncated: false,
  } satisfies BridgeEvent,
  unavailable: { type: "connectors.listed", state: "unavailable" } satisfies BridgeEvent,
  added: { type: "connector.added", requestId: "r1", name: "notion" } satisfies BridgeEvent,
  addDeclined: {
    type: "connector.add_failed",
    requestId: "r1",
    reason: "declined",
  } satisfies BridgeEvent,
  loginStarted: { type: "connector.login_started", name: "figma" } satisfies BridgeEvent,
  loginFailed: {
    type: "connector.login_failed",
    name: "figma",
    reason: "unknown_connector",
  } satisfies BridgeEvent,
  removed: { type: "connector.removed", requestId: "r3", name: "figma" } satisfies BridgeEvent,
  notRemovable: {
    type: "connector.remove_failed",
    requestId: "r3",
    reason: "not_removable",
  } satisfies BridgeEvent,
};

export const leakedSecret: AppCommand = {
  type: "connector.add",
  requestId: "r1",
  connector: {
    name: "notion",
    transport: "http",
    url: "https://mcp.notion.com/mcp",
    // @ts-expect-error aucun secret sur le fil : les clés se saisissent sur l'ordinateur
    headers: { Authorization: "Bearer x" },
  },
};

export const stdioWithEnv: AppCommand = {
  type: "connector.add",
  requestId: "r1",
  connector: {
    name: "github",
    transport: "stdio",
    command: "npx serveur",
    // @ts-expect-error aucun secret sur le fil : pas de variables d'environnement
    env: { GITHUB_TOKEN: "x" },
  },
};

export const claudeaiAdded: AppCommand = {
  type: "connector.add",
  requestId: "r1",
  // @ts-expect-error un connecteur claude.ai s'ajoute sur claude.ai, jamais depuis Open Space
  connector: { name: "Figma", transport: "claudeai" },
};

export const injectedScope: AppCommand = {
  type: "connector.remove",
  requestId: "r1",
  name: "figma",
  // @ts-expect-error le site ne choisit pas la portée : seule la portée `user` se retire
  scope: "project",
};

export const leakedArgs: BridgeEvent = {
  type: "connectors.listed",
  state: "ok",
  connectors: [
    {
      name: "github",
      scope: "user",
      removable: true,
      status: "connected",
      transport: "stdio",
      program: "npx",
      // @ts-expect-error jamais les arguments d'une commande (ils peuvent porter un secret)
      args: ["--token", "x"],
    },
  ],
  truncated: false,
};

export const removableClaudeai: BridgeEvent = {
  type: "connectors.listed",
  state: "ok",
  connectors: [
    // @ts-expect-error un connecteur claude.ai ne se retire jamais depuis Open Space
    {
      name: "claude.ai Figma",
      scope: "claudeai",
      removable: true,
      status: "connected",
      transport: "claudeai",
    },
  ],
  truncated: false,
};

export const projectScope: BridgeEvent = {
  type: "connectors.listed",
  state: "ok",
  connectors: [
    // @ts-expect-error portée jamais listée (D1) : ni `project`, ni `local`
    { name: "x", scope: "project", removable: false, status: "connected", transport: "http" },
  ],
  truncated: false,
};

export const unavailableWithList: BridgeEvent = {
  type: "connectors.listed",
  state: "unavailable",
  // @ts-expect-error indisponible : aucune liste, même vide
  connectors: [],
};

export const cliOutput: BridgeEvent = {
  type: "connector.add_failed",
  requestId: "r1",
  // @ts-expect-error raison énumérée seulement : jamais la sortie brute de la CLI
  reason: "Error: server already exists",
};

export const connectorTool: SessionToolRef = {
  // @ts-expect-error les connecteurs ne passent plus par les outils de session (#290)
  kind: "connector",
  id: "github",
  name: "GitHub",
  transport: "http",
  url: "https://x.example/mcp",
};

export const linkMethod: AppCommand = {
  type: "tool.link",
  tool: { kind: "plugin", id: "revue", name: "Revue", path: "revue" },
  // @ts-expect-error plus de méthode de liaison : le bridge ne fait plus d'OAuth
  method: "access_key",
};
