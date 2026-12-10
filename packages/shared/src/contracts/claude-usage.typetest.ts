/**
 * Tests de types du contrat de l'utilisation de Claude (#15) : jauge « Utilisation Claude » des
 * fenêtres « session » (5 h) et « semaine » (7 jours), alerte à 80 %, pause à 100 %. Vérifiés par
 * le compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un
 * `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  CLAUDE_USAGE_PROTOCOL_VERSION,
  ClaudeUsage,
  MAX_USAGE_RESET_HORIZON_MS,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  TaskFailureReason,
  USAGE_LIMIT_PERCENT,
  USAGE_WARNING_PERCENT,
  UsageLevel,
  UsageWindow,
  UsageWindowKind,
} from "../domain";
import type { USAGE_LEVELS, USAGE_WINDOW_KINDS } from "../domain";
import type { AppCommandType, BridgeEvent, BridgeEventType } from "./protocol";
import { BRIDGE_EVENT_TYPES } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ClaudeUsageEvent = Extract<BridgeEvent, { type: "claude.usage" }>;
type AvailableUsage = Extract<ClaudeUsage, { status: "available" }>;

export type ClaudeUsageContractTypeTests = [
  // Protocole v14 : ajout pur, la plage reste ouverte aux pairs v12 et v13 (fonction négociée).
  // (au moins v14 : les versions suivantes gardent l'utilisation de Claude)
  Expect<
    Equal<
      Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13>,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof CLAUDE_USAGE_PROTOCOL_VERSION, 14>>,
  // Un seul événement, aucune commande : le bridge pousse, le site ne demande jamais.
  Expect<Equal<Extract<BridgeEventType, "claude.usage">, "claude.usage">>,
  Expect<Equal<Extract<AppCommandType, `claude.${string}`>, "claude.check">>,
  Expect<Equal<Extract<AppCommandType, `usage.${string}`>, never>>,
  Expect<Equal<keyof ClaudeUsageEvent, "type" | "usage">>,
  Expect<Equal<ClaudeUsageEvent["usage"], ClaudeUsage>>,
  // Langage ubiquitaire : fenêtres, niveaux, seuils partagés.
  Expect<Equal<UsageWindowKind, "session" | "week">>,
  Expect<Equal<(typeof USAGE_WINDOW_KINDS)[number], UsageWindowKind>>,
  Expect<Equal<UsageLevel, "normal" | "near_limit" | "limit_reached">>,
  Expect<Equal<(typeof USAGE_LEVELS)[number], UsageLevel>>,
  Expect<Equal<typeof USAGE_WARNING_PERCENT, 80>>,
  Expect<Equal<typeof USAGE_LIMIT_PERCENT, 100>>,
  Expect<Equal<typeof MAX_USAGE_RESET_HORIZON_MS, number>>,
  // Disponibilité : suivie (abonnement), non suivie (clé d'API, Bedrock, Vertex), inconnue.
  Expect<Equal<ClaudeUsage["status"], "available" | "unavailable" | "unknown">>,
  Expect<Equal<keyof AvailableUsage, "status" | "observedAt" | "session" | "week">>,
  Expect<Equal<AvailableUsage["observedAt"], number>>,
  Expect<Equal<AvailableUsage["session"], UsageWindow | undefined>>,
  Expect<Equal<AvailableUsage["week"], UsageWindow | undefined>>,
  Expect<Equal<keyof Extract<ClaudeUsage, { status: "unavailable" }>, "status">>,
  Expect<Equal<keyof Extract<ClaudeUsage, { status: "unknown" }>, "status">>,
  // Fenêtre : pourcentage et remise à zéro facultatifs (indicateur à trois états sans eux).
  Expect<Equal<keyof UsageWindow, "percent" | "resetsAt" | "level">>,
  Expect<Equal<UsageWindow["percent"], number | undefined>>,
  Expect<Equal<UsageWindow["resetsAt"], number | undefined>>,
  Expect<Equal<UsageWindow["level"], UsageLevel>>,
  // Une tâche arrêtée par la limite n'est pas un échec d'exécution : elle reprendra.
  Expect<Equal<Extract<TaskFailureReason, "usage_limit">, "usage_limit">>,
];

export const claudeUsageContractValues = {
  eventTypes: BRIDGE_EVENT_TYPES.includes("claude.usage"),
  available: {
    type: "claude.usage",
    usage: {
      status: "available",
      observedAt: 1_765_000_000_000,
      session: { percent: 82, resetsAt: 1_765_010_000_000, level: "near_limit" },
      week: { percent: 40, resetsAt: 1_765_400_000_000, level: "normal" },
    },
  } satisfies BridgeEvent,
  // Le SDK ne donne qu'un état : la jauge devient un indicateur à trois états.
  stateOnly: {
    type: "claude.usage",
    usage: {
      status: "available",
      observedAt: 1_765_000_000_000,
      session: { level: "limit_reached" },
    },
  } satisfies BridgeEvent,
  unavailable: { type: "claude.usage", usage: { status: "unavailable" } } satisfies BridgeEvent,
  unknown: { type: "claude.usage", usage: { status: "unknown" } } satisfies BridgeEvent,
  limitFailure: {
    type: "task.failed",
    taskId: "t1",
    agentId: "a1",
    attemptId: "at1",
    reason: "usage_limit",
    message: "Limite d'utilisation de Claude atteinte",
  } satisfies BridgeEvent,
};

export const leakedTokens: BridgeEvent = {
  type: "claude.usage",
  usage: {
    status: "available",
    observedAt: 1,
    // @ts-expect-error vocabulaire « utilisation » : aucun compteur de tokens ne transite ici
    session: { level: "normal", tokens: 1_000 },
  },
};

export const unknownLevel: UsageWindow = {
  // @ts-expect-error niveau hors du langage ubiquitaire (le statut brut du SDK reste au bridge)
  level: "allowed_warning",
};

// @ts-expect-error la méthode d'identification ne quitte jamais le bridge
export const leakedMethod: ClaudeUsage = { status: "api_key" };

export const windowsWithoutSubscription: ClaudeUsage = {
  status: "unavailable",
  // @ts-expect-error sans abonnement, aucune fenêtre n'est transmise
  session: { level: "normal" },
};

export const unnamedWindow: ClaudeUsage = {
  status: "available",
  observedAt: 1,
  // @ts-expect-error seules les fenêtres « session » et « semaine » sont transmises
  seven_day_opus: { level: "normal" },
};
