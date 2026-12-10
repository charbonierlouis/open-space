import {
  USAGE_LEVELS,
  MAX_USAGE_RESET_HORIZON_MS,
  type UsageLevel,
} from "@open-space/shared/domain";
import type { UsageLink, UsageNotice } from "../application/ports";
import { UNKNOWN_USAGE, type UsageState, type WindowUsage } from "../domain/claude-usage";

/** Message du canal : enveloppe seulement, le contenu est revalidé ici (jamais supposé conforme). */
export interface ChannelMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * Forme structurelle du canal vers le bridge (celui du contexte `bridge-connection`) : déclarée ici
 * pour que les contextes restent étanches ; la composition les raccorde.
 */
export interface ChannelLike {
  subscribe(
    listener: (signal: { type: "message"; message: ChannelMessage } | { type: "unlinked" }) => void,
  ): () => void;
}

/**
 * Avance maximale admise de `observedAt` sur l'horloge du navigateur (même machine que le bridge :
 * seule une dérive ou une valeur forgée peut dépasser) ; au-delà, l'observation est inconnue.
 */
export const MAX_OBSERVED_AHEAD_MS = 5 * 60_000;

const WINDOW_FIELDS: ReadonlySet<string> = new Set(["percent", "resetsAt", "level"]);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

/**
 * Fenêtre du protocole → domaine ; `null` si elle est invalide (champ inconnu, pourcentage non
 * entier de 0 à 100, niveau hors liste, remise à zéro non entière ou au-delà de l'horizon) : une
 * fenêtre douteuse est ignorée, jamais corrigée.
 */
function toWindow(value: unknown, observedAt: number): WindowUsage | null {
  if (!isObject(value)) return null;
  if (Object.keys(value).some((key) => !WINDOW_FIELDS.has(key))) return null;
  const { percent, resetsAt, level } = value;
  if (typeof level !== "string" || !(USAGE_LEVELS as readonly string[]).includes(level))
    return null;
  if (percent !== undefined && !(isInteger(percent) && percent >= 0 && percent <= 100)) return null;
  if (
    resetsAt !== undefined &&
    !(isInteger(resetsAt) && resetsAt >= 0 && resetsAt <= observedAt + MAX_USAGE_RESET_HORIZON_MS)
  ) {
    return null;
  }
  return {
    percent: percent ?? null,
    resetsAt: resetsAt ?? null,
    level: level as UsageLevel,
  };
}

/** `claude.usage.usage` (valeur non fiable) → état du domaine ; tout ce qui sort de l'union vaut `unknown`. */
export function toUsageState(value: unknown, now: number = Date.now()): UsageState {
  if (!isObject(value)) return UNKNOWN_USAGE;
  if (value.status === "unavailable") return { kind: "unavailable" };
  if (value.status !== "available") return UNKNOWN_USAGE;
  const { observedAt } = value;
  if (!isInteger(observedAt) || observedAt < 0 || observedAt > now + MAX_OBSERVED_AHEAD_MS) {
    return UNKNOWN_USAGE;
  }
  return {
    kind: "available",
    observedAt,
    session: toWindow(value.session, observedAt),
    week: toWindow(value.week, observedAt),
  };
}

/** Couche anti-corruption : `claude.usage` du bridge → utilisation du domaine. */
export class BridgeUsageLink implements UsageLink {
  constructor(
    private readonly channel: ChannelLike,
    private readonly now: () => number = Date.now,
  ) {}

  subscribe(listener: (notice: UsageNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      const { message } = signal;
      if (message.type === "task.failed" && message.reason === "usage_limit") {
        return listener({ type: "limit_hit" });
      }
      if (message.type !== "claude.usage") return;
      listener({ type: "usage", usage: toUsageState(message.usage, this.now()) });
    });
  }
}
