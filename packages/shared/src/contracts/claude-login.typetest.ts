/**
 * Tests de types de la connexion à Claude lancée depuis le site (#216, protocole v25) : commande
 * `claude.login`, réponses `claude.login_started` / `claude.login_failed` à l'émetteur seul, raison
 * d'échec `not_signed_in` des tâches, des décisions et de la discussion du CEO, version
 * d'introduction négociée. Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`,
 * qui lance `tsc --noEmit`). Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme
 * interdite doit bien être refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import {
  CEO_CHAT_FAILURE_REASONS,
  CEO_FAILURE_REASONS,
  CLAUDE_LOGIN_FAILURE_REASONS,
  TASK_FAILURE_REASONS,
  type CeoChatFailureReason,
  type CeoFailureReason,
  type ClaudeLoginFailureReason,
  type TaskFailureReason,
} from "../domain";
import type {
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CLAUDE_USAGE_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "../domain";
import {
  APP_COMMAND_TYPES,
  BRIDGE_EVENT_TYPES,
  type AppCommand,
  type AppCommandType,
  type BridgeEvent,
  type BridgeEventType,
} from "./protocol";
import type { CLAUDE_LOGIN_PROTOCOL_VERSION as CONTRACT_CLAUDE_LOGIN_PROTOCOL_VERSION } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ClaudeLogin = Extract<AppCommand, { type: "claude.login" }>;
type ClaudeLoginStarted = Extract<BridgeEvent, { type: "claude.login_started" }>;
type ClaudeLoginFailed = Extract<BridgeEvent, { type: "claude.login_failed" }>;

export type ClaudeLoginContractTypeTests = [
  // Protocole v25 ou plus : ajout pur, négocié.
  // Minimum relevé à v27 par #290 ; la version courante est épinglée par le contrat du dernier
  // changement (`claude-connectors.typetest.ts`).
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<Exclude<typeof PROTOCOL_VERSION, 21 | 22 | 23 | 24>, typeof PROTOCOL_VERSION>>,
  Expect<Equal<typeof CLAUDE_LOGIN_PROTOCOL_VERSION, 25>>,
  Expect<Equal<typeof CONTRACT_CLAUDE_LOGIN_PROTOCOL_VERSION, 25>>,
  // Une commande de plus dans l'espace `claude.` ; deux réponses `claude.login_*`, rien d'autre.
  Expect<Equal<Extract<AppCommandType, `claude.${string}`>, "claude.check" | "claude.login">>,
  Expect<
    Equal<
      Extract<BridgeEventType, `claude.login${string}`>,
      "claude.login_started" | "claude.login_failed"
    >
  >,
  // La demande ne porte rien : aucun chemin, aucune commande, aucun argument venu du site.
  Expect<Equal<keyof ClaudeLogin, "type">>,
  // Les réponses ne disent que « lancé » ou une raison énumérée : ni chemin, ni texte, ni compte.
  Expect<Equal<keyof ClaudeLoginStarted, "type">>,
  Expect<Equal<keyof ClaudeLoginFailed, "type" | "reason">>,
  Expect<Equal<ClaudeLoginFailed["reason"], ClaudeLoginFailureReason>>,
  Expect<Equal<ClaudeLoginFailureReason, "binary_not_found" | "no_terminal">>,
  Expect<Equal<(typeof CLAUDE_LOGIN_FAILURE_REASONS)[number], ClaudeLoginFailureReason>>,
  // `not_signed_in` dans les trois raisons d'échec d'une session Claude.
  Expect<
    Equal<
      TaskFailureReason,
      "interrupted" | "max_turns" | "execution_error" | "usage_limit" | "not_signed_in"
    >
  >,
  Expect<Equal<(typeof TASK_FAILURE_REASONS)[number], TaskFailureReason>>,
  Expect<Equal<Extract<CeoFailureReason, "not_signed_in">, "not_signed_in">>,
  Expect<Equal<Extract<CeoChatFailureReason, "not_signed_in">, "not_signed_in">>,
  // Négociée après l'utilisation de Claude : un pair v14 à v24 reçoit `execution_error` à la place.
  Expect<
    Equal<
      Exclude<typeof CLAUDE_LOGIN_PROTOCOL_VERSION, typeof CLAUDE_USAGE_PROTOCOL_VERSION>,
      typeof CLAUDE_LOGIN_PROTOCOL_VERSION
    >
  >,
];

export const claudeLoginContractValues = {
  commandTypes: APP_COMMAND_TYPES.includes("claude.login"),
  eventTypes:
    BRIDGE_EVENT_TYPES.includes("claude.login_started") &&
    BRIDGE_EVENT_TYPES.includes("claude.login_failed"),
  taskReasons: TASK_FAILURE_REASONS.includes("not_signed_in"),
  ceoReasons: CEO_FAILURE_REASONS.includes("not_signed_in"),
  ceoChatReasons: CEO_CHAT_FAILURE_REASONS.includes("not_signed_in"),
  loginReasons: CLAUDE_LOGIN_FAILURE_REASONS satisfies readonly ClaudeLoginFailureReason[],
  login: { type: "claude.login" } satisfies AppCommand,
  started: { type: "claude.login_started" } satisfies BridgeEvent,
  binaryNotFound: { type: "claude.login_failed", reason: "binary_not_found" } satisfies BridgeEvent,
  noTerminal: { type: "claude.login_failed", reason: "no_terminal" } satisfies BridgeEvent,
  taskNotSignedIn: {
    type: "task.failed",
    taskId: "t1",
    agentId: "a1",
    attemptId: "at1",
    reason: "not_signed_in",
    message: "Claude n'est pas connecté sur cet ordinateur",
  } satisfies BridgeEvent,
  ceoNotSignedIn: {
    type: "ceo.failed",
    requestId: "r1",
    taskId: "t1",
    reason: "not_signed_in",
    message: "Claude n'est pas connecté sur cet ordinateur",
  } satisfies BridgeEvent,
  ceoChatNotSignedIn: {
    type: "ceo.chat_failed",
    requestId: "r1",
    reason: "not_signed_in",
    message: "Claude n'est pas connecté sur cet ordinateur",
  } satisfies BridgeEvent,
};

// @ts-expect-error le site ne choisit jamais le programme lancé sur l'ordinateur
export const injectedCommand: AppCommand = { type: "claude.login", command: "calc.exe" };

export const leakedPath: BridgeEvent = {
  type: "claude.login_started",
  // @ts-expect-error le chemin du binaire ne quitte jamais le bridge
  executable: "C:/claude.exe",
};

export const leakedError: BridgeEvent = {
  type: "claude.login_failed",
  // @ts-expect-error raison énumérée seulement : jamais le texte brut d'une erreur système
  reason: "spawn ENOENT",
};

export const freeText: BridgeEvent = {
  type: "claude.login_failed",
  reason: "no_terminal",
  // @ts-expect-error l'échec du lancement ne porte aucun message libre
  message: "x",
};
