import {
  MAX_USAGE_RESET_HORIZON_MS,
  USAGE_LEVELS,
  USAGE_LIMIT_PERCENT,
  USAGE_WARNING_PERCENT,
  type ClaudeUsage,
  type UsageLevel,
  type UsageWindow,
} from "@open-space/shared/domain";

// Contexte « Utilisation de Claude » (#15) : règles pures qui transforment ce que le SDK observe
// (fractions, secondes) en `ClaudeUsage` du protocole (pourcentages, millisecondes). Aucune
// dépendance technique : l'horloge est un paramètre.

/**
 * Limite observée :
 *  - `five_hour` : la session (fenêtre de 5 heures) ;
 *  - `seven_day` : la semaine, limite globale ;
 *  - `seven_day_scoped` : une limite hebdomadaire par modèle ou « overage_included ».
 */
export type LimitKind = "five_hour" | "seven_day" | "seven_day_scoped";

/** Statut de la limite côté serveur de Claude. */
export type LimitStatus = "allowed" | "allowed_warning" | "rejected";

/**
 * Une observation du SDK pour UNE limite, dans ses unités : `utilization` fraction (0–1, peut
 * dépasser 1), `resetsAt` en secondes depuis l'epoch. Tout est optionnel : le SDK n'en donne
 * parfois qu'une partie.
 */
export interface LimitReading {
  limit: LimitKind;
  utilization?: number;
  resetsAt?: number;
  status?: LimitStatus;
}

export const UNKNOWN_USAGE: ClaudeUsage = { status: "unknown" };
export const UNAVAILABLE_USAGE: ClaudeUsage = { status: "unavailable" };

/** Tolérance qui absorbe l'erreur des flottants (0,29 × 100 vaut 28,999…). */
const PERCENT_EPSILON = 1e-6;

function percentOf(utilization: number | undefined): number | undefined {
  if (utilization === undefined || !Number.isFinite(utilization)) return undefined;
  const percent = Math.floor(utilization * 100 + PERCENT_EPSILON);
  return Math.min(Math.max(percent, 0), USAGE_LIMIT_PERCENT);
}

function levelOf(percent: number | undefined, status: LimitStatus | undefined): UsageLevel {
  if (status === "rejected") return "limit_reached";
  if (percent !== undefined) {
    if (percent >= USAGE_LIMIT_PERCENT) return "limit_reached";
    return percent >= USAGE_WARNING_PERCENT ? "near_limit" : "normal";
  }
  return status === "allowed_warning" ? "near_limit" : "normal";
}

const higher = (a: UsageLevel, b: UsageLevel): UsageLevel =>
  USAGE_LEVELS.indexOf(a) >= USAGE_LEVELS.indexOf(b) ? a : b;

/** Remise à zéro en ms ; absente si invalide ou trop lointaine (jamais d'horodatage douteux). */
function resetsAtMs(seconds: number | undefined, now: number): number | undefined {
  if (seconds === undefined || !Number.isFinite(seconds)) return undefined;
  const ms = Math.round(seconds * 1000);
  return ms > 0 && ms <= now + MAX_USAGE_RESET_HORIZON_MS ? ms : undefined;
}

interface Reading {
  limit: LimitKind;
  percent: number | undefined;
  resetsAt: number | undefined;
  level: UsageLevel;
}

function normalize(reading: LimitReading, now: number): Reading {
  const percent = percentOf(reading.utilization);
  return {
    limit: reading.limit,
    percent,
    resetsAt: resetsAtMs(reading.resetsAt, now),
    level: levelOf(percent, reading.status),
  };
}

function window(percent: number | undefined, resetsAt: number | undefined, level: UsageLevel) {
  const result: UsageWindow = {
    ...(percent === undefined ? {} : { percent }),
    ...(resetsAt === undefined ? {} : { resetsAt }),
    level,
  };
  return result;
}

/** Session : une seule limite ; le niveau observé remplace l'ancien, le reste se complète. */
function mergeSession(previous: UsageWindow | undefined, readings: Reading[]) {
  const reading = readings.at(-1);
  if (!reading) return previous;
  return window(
    reading.percent ?? previous?.percent,
    reading.resetsAt ?? previous?.resetsAt,
    reading.level,
  );
}

/**
 * Semaine : pourcentage de la limite globale ; niveau le plus haut des limites observées (une
 * observation sans limite globale ne baisse jamais le niveau connu) ; remise à zéro de la limite
 * atteinte quand il y en a une.
 */
function mergeWeek(previous: UsageWindow | undefined, readings: Reading[]) {
  if (readings.length === 0) return previous;
  const global = readings.filter((r) => r.limit === "seven_day").at(-1);
  const observedLevel = readings.reduce<UsageLevel>((level, r) => higher(level, r.level), "normal");
  const level = global ? observedLevel : higher(previous?.level ?? "normal", observedLevel);
  const reached = readings
    .filter((r) => r.level === "limit_reached" && r.resetsAt !== undefined)
    .map((r) => r.resetsAt as number);
  const resetsAt =
    reached.length > 0
      ? Math.max(...reached)
      : (global?.resetsAt ??
        previous?.resetsAt ??
        readings.find((r) => r.resetsAt !== undefined)?.resetsAt);
  return window(global?.percent ?? previous?.percent, resetsAt, level);
}

/**
 * Fusionne des observations du SDK dans l'état précédent : une observation de la seule fenêtre
 * limitante n'efface pas l'autre. Sans observation exploitable, l'état précédent est conservé tel
 * quel. Une fenêtre déjà remise à zéro à `now` repart à 0 %.
 */
export function observeUsage(
  previous: ClaudeUsage,
  readings: readonly LimitReading[],
  now: number,
): ClaudeUsage {
  // Sans limite d'abonnement connue, un refus sans aucune donnée de fenêtre (ni utilisation ni
  // remise à zéro : p. ex. un 429 de clé d'API) ne prouve rien et ne fait pas sortir de « indisponible ».
  const usable =
    previous.status === "unavailable"
      ? readings.filter((r) => r.utilization !== undefined || r.resetsAt !== undefined)
      : readings;
  if (usable.length === 0) return previous;
  const normalized = usable.map((reading) => normalize(reading, now));
  const base = previous.status === "available" ? resetExpiredWindows(previous, now) : undefined;
  const session = mergeSession(
    base?.status === "available" ? base.session : undefined,
    normalized.filter((r) => r.limit === "five_hour"),
  );
  const week = mergeWeek(
    base?.status === "available" ? base.week : undefined,
    normalized.filter((r) => r.limit !== "five_hour"),
  );
  return resetExpiredWindows(
    {
      status: "available",
      observedAt: now,
      ...(session ? { session } : {}),
      ...(week ? { week } : {}),
    },
    now,
  );
}

function resetWindow(w: UsageWindow | undefined, now: number): UsageWindow | undefined {
  if (w?.resetsAt === undefined || w.resetsAt > now) return w;
  return { percent: 0, level: "normal" };
}

/**
 * Remet à zéro (0 %, normale, remise à zéro inconnue) toute fenêtre dont `resetsAt` est passé.
 * Renvoie le même objet quand il n'y a rien à faire.
 */
export function resetExpiredWindows(usage: ClaudeUsage, now: number): ClaudeUsage {
  if (usage.status !== "available") return usage;
  const session = resetWindow(usage.session, now);
  const week = resetWindow(usage.week, now);
  if (session === usage.session && week === usage.week) return usage;
  return {
    status: "available",
    observedAt: usage.observedAt,
    ...(session ? { session } : {}),
    ...(week ? { week } : {}),
  };
}

/** Prochaine remise à zéro connue (ms), la plus proche des fenêtres ; absente si aucune. */
export function nextResetAt(usage: ClaudeUsage): number | undefined {
  if (usage.status !== "available") return undefined;
  const times = [usage.session?.resetsAt, usage.week?.resetsAt].filter(
    (t): t is number => t !== undefined,
  );
  return times.length > 0 ? Math.min(...times) : undefined;
}

const sameWindow = (a: UsageWindow | undefined, b: UsageWindow | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.percent === b.percent &&
    a.resetsAt === b.resetsAt &&
    a.level === b.level);

/** Vrai si l'utilisation diffère, hors `observedAt` (une simple relecture ne se diffuse pas). */
export function usageChanged(a: ClaudeUsage, b: ClaudeUsage): boolean {
  if (a.status !== b.status) return true;
  if (a.status !== "available" || b.status !== "available") return false;
  return !sameWindow(a.session, b.session) || !sameWindow(a.week, b.week);
}

/**
 * Vrai si une fenêtre est atteinte sans remise à zéro connue : rien ne la lèvera d'elle-même, donc
 * chaque nouvelle coupure doit être diffusée même si l'état est identique.
 */
export function hasLimitWithoutReset(usage: ClaudeUsage): boolean {
  if (usage.status !== "available") return false;
  return [usage.session, usage.week].some(
    (w) => w?.level === "limit_reached" && w.resetsAt === undefined,
  );
}
