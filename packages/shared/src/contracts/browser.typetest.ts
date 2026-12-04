/**
 * Tests de types du contrat du navigateur piloté par les agents (#120). Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import type {
  BROWSER_ACTION_KINDS,
  BROWSER_ACTION_OUTCOMES,
  BROWSER_AGENT_TOOL_PREFIX,
  BROWSER_AGENT_TOOLS,
  BROWSER_DOMAIN_PATTERN,
  BROWSER_MCP_SERVER_NAME,
  BROWSER_SENSITIVE_REASONS,
  BROWSER_SESSION_STATES,
  BrowserActionKind,
  BrowserActionOutcome,
  BrowserAgentTool,
  BrowserSensitiveReason,
  BrowserSessionState,
  Id,
  MAX_BROWSER_ALLOWED_DOMAINS,
  MAX_BROWSER_DOMAIN_LENGTH,
  PROTOCOL_VERSION,
  TOOL_ID_PATTERN,
} from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  BrowserActionEntry,
  BrowserPolicy,
  MAX_BROWSER_ACTION_MESSAGE_LENGTH,
  MAX_BROWSER_ACTION_TARGET_LENGTH,
  MAX_BROWSER_FRAME_DATA_LENGTH,
  MAX_BROWSER_FRAME_HEIGHT,
  MAX_BROWSER_FRAME_WIDTH,
  MAX_BROWSER_FRAMES_PER_SECOND,
  MAX_BROWSER_URL_LENGTH,
  MAX_BROWSER_WATCHES_PER_CONNECTION,
  MAX_REPLAYED_BROWSER_ACTIONS,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type TaskAssign = Extract<AppCommand, { type: "task.assign" }>;
type BrowserFrame = Extract<BridgeEvent, { type: "browser.frame" }>;
type BrowserAction = Extract<BridgeEvent, { type: "browser.action" }>;
type BrowserState = Extract<BridgeEvent, { type: "browser.state" }>;

/** Toutes les commandes du navigateur visent un agent, et rien d'autre. */
type BrowserCommand = Extract<AppCommand, { type: `browser.${string}` }>;

export type BrowserContractTypeTests = [
  // Protocole v9 : un bridge v8 répondrait `unsupported` pour le navigateur et `error` aux
  // commandes `browser.*`.
  Expect<
    Equal<Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8>, typeof PROTOCOL_VERSION>
  >,
  // Outils de l'agent : serveur MCP en processus dont le nom contient `_`, donc impossible pour un
  // connecteur (`TOOL_ID_PATTERN`) et distinct du serveur de verdict `open_space`.
  Expect<Equal<typeof BROWSER_MCP_SERVER_NAME, "open_space_browser">>,
  Expect<Equal<typeof BROWSER_AGENT_TOOL_PREFIX, "mcp__open_space_browser__">>,
  Expect<Equal<typeof TOOL_ID_PATTERN, RegExp>>,
  Expect<Equal<BrowserAgentTool, "navigate" | "click" | "type" | "snapshot" | "screenshot">>,
  Expect<Equal<(typeof BROWSER_AGENT_TOOLS)[number], BrowserAgentTool>>,
  // Journal : les actions de l'agent, plus le téléchargement déclenché par une page.
  Expect<Equal<BrowserActionKind, BrowserAgentTool | "download">>,
  Expect<Equal<(typeof BROWSER_ACTION_KINDS)[number], BrowserActionKind>>,
  Expect<
    Equal<
      BrowserSensitiveReason,
      | "form_submit"
      | "purchase"
      | "download"
      | "file_upload"
      | "password_field"
      | "domain_not_allowed"
      | "blocked_url"
    >
  >,
  Expect<Equal<(typeof BROWSER_SENSITIVE_REASONS)[number], BrowserSensitiveReason>>,
  Expect<
    Equal<
      BrowserActionOutcome,
      "awaiting_permission" | "done" | "failed" | "denied" | "refused" | "stopped"
    >
  >,
  Expect<Equal<(typeof BROWSER_ACTION_OUTCOMES)[number], BrowserActionOutcome>>,
  Expect<Equal<BrowserSessionState, "idle" | "starting" | "active" | "taken_over" | "stopped">>,
  Expect<Equal<(typeof BROWSER_SESSION_STATES)[number], BrowserSessionState>>,
  // Liste de domaines autorisés : règle partagée (constantes seulement).
  Expect<Equal<typeof BROWSER_DOMAIN_PATTERN, RegExp>>,
  Expect<Equal<typeof MAX_BROWSER_ALLOWED_DOMAINS, 50>>,
  Expect<Equal<typeof MAX_BROWSER_DOMAIN_LENGTH, 253>>,
  Expect<Equal<TaskAssign["browser"], BrowserPolicy | undefined>>,
  Expect<Equal<keyof BrowserPolicy, "allowedDomains">>,
  Expect<Equal<BrowserPolicy["allowedDomains"], string[] | undefined>>,
  // Bornes du transport.
  Expect<Equal<typeof MAX_BROWSER_FRAME_DATA_LENGTH, 262_144>>,
  Expect<Equal<typeof MAX_BROWSER_FRAME_WIDTH, 1280>>,
  Expect<Equal<typeof MAX_BROWSER_FRAME_HEIGHT, 800>>,
  Expect<Equal<typeof MAX_BROWSER_FRAMES_PER_SECOND, 8>>,
  Expect<Equal<typeof MAX_BROWSER_URL_LENGTH, 2_048>>,
  Expect<Equal<typeof MAX_BROWSER_ACTION_TARGET_LENGTH, 120>>,
  Expect<Equal<typeof MAX_BROWSER_ACTION_MESSAGE_LENGTH, 200>>,
  Expect<Equal<typeof MAX_REPLAYED_BROWSER_ACTIONS, 50>>,
  Expect<Equal<typeof MAX_BROWSER_WATCHES_PER_CONNECTION, 4>>,
  // Types de messages : exactement ceux-ci, aucune commande ne transporte d'entrée clavier ou souris.
  Expect<
    Equal<
      Extract<AppCommandType, `browser.${string}`>,
      "browser.watch" | "browser.unwatch" | "browser.stop" | "browser.takeover" | "browser.resume"
    >
  >,
  Expect<Equal<keyof BrowserCommand, "type" | "agentId">>,
  Expect<Equal<BrowserCommand["agentId"], Id>>,
  Expect<
    Equal<
      Extract<BridgeEventType, `browser.${string}`>,
      "browser.frame" | "browser.action" | "browser.state"
    >
  >,
  // Image : JPEG en base64 (sans préfixe `data:`), dimensions, URL affichable, séquence.
  Expect<
    Equal<
      keyof BrowserFrame,
      "type" | "agentId" | "taskId" | "seq" | "data" | "width" | "height" | "url" | "timestamp"
    >
  >,
  // Journal : jamais la valeur saisie, seulement sa longueur.
  Expect<
    Equal<
      keyof BrowserActionEntry,
      | "actionId"
      | "kind"
      | "target"
      | "url"
      | "outcome"
      | "sensitive"
      | "typedLength"
      | "requestId"
      | "message"
      | "timestamp"
    >
  >,
  Expect<Equal<Omit<BrowserAction, "type" | "agentId" | "taskId">, BrowserActionEntry>>,
  Expect<Equal<BrowserActionEntry["kind"], BrowserActionKind>>,
  Expect<Equal<BrowserActionEntry["outcome"], BrowserActionOutcome>>,
  Expect<Equal<BrowserActionEntry["sensitive"], BrowserSensitiveReason | undefined>>,
  Expect<Equal<BrowserActionEntry["typedLength"], number | undefined>>,
  Expect<Equal<keyof BrowserState, "type" | "agentId" | "taskId" | "state" | "url" | "message">>,
  Expect<Equal<BrowserState["state"], BrowserSessionState>>,
  Expect<Equal<BrowserState["taskId"], Id | undefined>>,
];

// Formes valides.
export const typed: BrowserActionEntry = {
  actionId: "a3",
  kind: "type",
  target: "zone de texte « Nom »",
  url: "http://127.0.0.1:5173/commande",
  outcome: "done",
  typedLength: 5,
  timestamp: 0,
};
export const submit: BrowserActionEntry = {
  actionId: "a4",
  kind: "click",
  target: "bouton « Passer la commande »",
  url: "http://127.0.0.1:5173/commande",
  outcome: "awaiting_permission",
  sensitive: "purchase",
  requestId: "r1",
  timestamp: 0,
};
export const stop: AppCommand = { type: "browser.stop", agentId: "agent-1" };

// Formes interdites.
export const typedWithValue: BrowserActionEntry = {
  actionId: "a5",
  kind: "type",
  url: "https://example.com",
  outcome: "done",
  timestamp: 0,
  // @ts-expect-error la valeur saisie ne transite jamais dans le journal
  value: "secret",
};
export const unknownOutcome: BrowserActionEntry = {
  actionId: "a6",
  kind: "click",
  url: "https://example.com",
  // @ts-expect-error issue inconnue
  outcome: "skipped",
  timestamp: 0,
};
// @ts-expect-error une commande du navigateur désigne toujours un agent
export const watchWithoutAgent: AppCommand = { type: "browser.watch" };
export const takeoverWithInput: AppCommand = {
  type: "browser.takeover",
  agentId: "agent-1",
  // @ts-expect-error la prise de main v1 ne transporte aucune entrée clavier ou souris
  keys: "Enter",
};
