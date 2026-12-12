/**
 * Tests de types du contrat des outils de session (#117). Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import type {
  BROWSER_TOOL_ID,
  COMMAND_ARGUMENT_SEPARATOR,
  COMMAND_QUOTING_CHARACTERS,
  LOCAL_TOOL_HOSTS,
  MAX_COMPANY_TOOLS,
  MAX_TOOL_COMMAND_LENGTH,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_LINK_MESSAGE_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  MAX_TOOL_URL_LENGTH,
  PROTOCOL_VERSION,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  STDIO_PROGRAM_PATTERN,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
  TOOL_KINDS,
  TOOL_LINK_STATUSES,
  TOOL_TRANSPORTS,
  ToolKind,
  ToolLinkStatus,
  ToolTransport,
} from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  SessionToolRef,
  ToolLinkReport,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
/** Toutes les clés présentes dans au moins un membre de l'union. */
type KeysOfUnion<T> = T extends unknown ? keyof T : never;

type TaskAssign = Extract<AppCommand, { type: "task.assign" }>;
type TaskStarted = Extract<BridgeEvent, { type: "task.started" }>;
type ToolLink = Extract<AppCommand, { type: "tool.link" }>;
type ToolsCheck = Extract<AppCommand, { type: "tools.check" }>;
type ToolStatus = Extract<BridgeEvent, { type: "tool.status" }>;
type ToolsChecked = Extract<BridgeEvent, { type: "tools.checked" }>;

export type SessionToolsContractTypeTests = [
  // Protocole v8 : un bridge v7 ignorerait `task.assign.tools` (sessions sans outils, sans erreur).
  Expect<
    Equal<Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7>, typeof PROTOCOL_VERSION>
  >,
  // Vocabulaire commun au catalogue du web (#116) et au bridge.
  Expect<Equal<ToolKind, "connector" | "plugin" | "browser">>,
  Expect<Equal<ToolTransport, "stdio" | "http" | "sse">>,
  Expect<Equal<(typeof TOOL_KINDS)[number], ToolKind>>,
  Expect<Equal<(typeof TOOL_TRANSPORTS)[number], ToolTransport>>,
  Expect<Equal<typeof BROWSER_TOOL_ID, "browser">>,
  Expect<
    Equal<
      ToolLinkStatus,
      | "linked"
      | "unlinked"
      | "changed"
      | "awaiting_local_approval"
      | "connecting"
      | "expired"
      | "unreachable"
      | "invalid"
      | "unsupported"
    >
  >,
  Expect<Equal<(typeof TOOL_LINK_STATUSES)[number], ToolLinkStatus>>,
  // Règles de validation partagées : des constantes (motifs et bornes), jamais des fonctions.
  Expect<Equal<typeof TOOL_ID_PATTERN, RegExp>>,
  Expect<Equal<typeof SHELL_METACHARACTERS, RegExp>>,
  Expect<Equal<typeof COMMAND_QUOTING_CHARACTERS, RegExp>>,
  Expect<Equal<typeof COMMAND_ARGUMENT_SEPARATOR, RegExp>>,
  Expect<Equal<typeof STDIO_PROGRAM_PATTERN, RegExp>>,
  Expect<Equal<typeof TOOL_CONTROL_CHARACTERS, RegExp>>,
  Expect<Equal<typeof SECRET_IN_COMMAND, RegExp>>,
  Expect<Equal<typeof SECRET_PARAMETER_NAME, RegExp>>,
  Expect<Equal<typeof LOCAL_TOOL_HOSTS, readonly string[]>>,
  Expect<Equal<typeof MAX_TOOL_ID_LENGTH, 40>>,
  Expect<Equal<typeof MAX_TOOL_NAME_LENGTH, 80>>,
  Expect<Equal<typeof MAX_TOOL_COMMAND_LENGTH, 300>>,
  Expect<Equal<typeof MAX_TOOL_PATH_LENGTH, 300>>,
  Expect<Equal<typeof MAX_TOOL_URL_LENGTH, 500>>,
  Expect<Equal<typeof MAX_COMPANY_TOOLS, 50>>,
  Expect<Equal<typeof MAX_TOOL_LINK_MESSAGE_LENGTH, 200>>,
  // Référence d'outil de session : liste FERMÉE de champs, aucun secret (ni `env`, ni `headers`).
  Expect<
    Equal<
      KeysOfUnion<SessionToolRef>,
      "kind" | "id" | "name" | "transport" | "command" | "url" | "path"
    >
  >,
  Expect<Equal<SessionToolRef["kind"], ToolKind>>,
  // `tools` facultatif : absent = aucun outil externe (affectations actuelles inchangées).
  Expect<Equal<TaskAssign["tools"], SessionToolRef[] | undefined>>,
  // La session démarre sans les outils indisponibles, et l'app sait lesquels et pourquoi.
  Expect<Equal<TaskStarted["unavailableTools"], ToolLinkReport[] | undefined>>,
  Expect<Equal<keyof ToolLinkReport, "toolId" | "status" | "message">>,
  Expect<Equal<ToolLinkReport["status"], ToolLinkStatus>>,
  // Le navigateur ne peut que DEMANDER une liaison ou un état : aucune commande d'accord. Les
  // commandes de la découverte (#148) ne relient rien non plus : ranger un secret n'est pas relier ;
  // la sonde d'adresse (#192) non plus.
  Expect<
    Equal<
      Extract<AppCommandType, `tool${string}`>,
      "tool.link" | "tools.check" | "tools.discover" | "tools.store_secrets" | "tools.probe"
    >
  >,
  // `method` (#191, v19) : facultatif, choisit seulement entre OAuth et clé, jamais un secret.
  Expect<Equal<keyof ToolLink, "type" | "tool" | "method">>,
  Expect<Equal<ToolLink["tool"], SessionToolRef>>,
  Expect<Equal<keyof ToolsCheck, "type" | "tools">>,
  Expect<Equal<ToolsCheck["tools"], SessionToolRef[]>>,
  Expect<
    Equal<
      Extract<BridgeEventType, `tool${string}`>,
      "tool.status" | "tools.checked" | "tools.discovered" | "tools.secrets_stored" | "tools.probed"
    >
  >,
  Expect<Equal<Omit<ToolStatus, "type">, ToolLinkReport>>,
  Expect<Equal<keyof ToolsChecked, "type" | "tools">>,
  Expect<Equal<ToolsChecked["tools"], ToolLinkReport[]>>,
];

// Formes valides.
export const stdioConnector: SessionToolRef = {
  kind: "connector",
  id: "github",
  name: "GitHub",
  transport: "stdio",
  command: "npx -y @modelcontextprotocol/server-github@2025.4.8",
};
export const httpConnector: SessionToolRef = {
  kind: "connector",
  id: "notion",
  name: "Notion",
  transport: "http",
  url: "https://mcp.notion.com/mcp",
};
export const plugin: SessionToolRef = { kind: "plugin", id: "revue", name: "Revue", path: "revue" };
export const browser: SessionToolRef = { kind: "browser", id: "browser", name: "Navigateur" };

// Formes interdites : champ d'un autre transport, ou champ secret.
export const stdioWithUrl: SessionToolRef = {
  kind: "connector",
  id: "x",
  name: "X",
  transport: "stdio",
  command: "x",
  // @ts-expect-error une commande locale n'a pas d'URL
  url: "https://x.example",
};
export const httpWithCommand: SessionToolRef = {
  kind: "connector",
  id: "x",
  name: "X",
  transport: "http",
  url: "https://x.example",
  // @ts-expect-error un serveur distant n'a pas de commande
  command: "x",
};
export const pluginWithTransport: SessionToolRef = {
  kind: "plugin",
  id: "x",
  name: "X",
  path: "x",
  // @ts-expect-error un plugin n'a pas de transport
  transport: "stdio",
};
// @ts-expect-error l'identifiant du navigateur est toujours `browser`
export const browserWithOtherId: SessionToolRef = { kind: "browser", id: "chrome", name: "Chrome" };
export const connectorWithHeaders: SessionToolRef = {
  kind: "connector",
  id: "x",
  name: "X",
  transport: "sse",
  url: "https://x.example/sse",
  // @ts-expect-error aucun secret sur le fil : pas d'en-têtes
  headers: { Authorization: "Bearer x" },
};
export const stdioWithEnv: SessionToolRef = {
  kind: "connector",
  id: "x",
  name: "X",
  transport: "stdio",
  command: "x",
  // @ts-expect-error aucun secret sur le fil : pas de variables d'environnement
  env: { TOKEN: "x" },
};
