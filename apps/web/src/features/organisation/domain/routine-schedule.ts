import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import {
  cronMatchesDate,
  cronMinGapMinutes,
  cronMinutesOfDay,
  parseCron,
  type CronFields,
} from "./routine-cron";
import {
  addDays,
  daysInMonth,
  localDateOf,
  resolveLocalDay,
  weekdayOf,
  type LocalDate,
} from "./routine-time";

// Planning d'une routine (#122) et calcul de ses échéances : fonctions pures, sans horloge (l'instant
// de référence est un paramètre), identiques sur le serveur et dans l'aperçu du navigateur.

/** Fréquence minimale d'une routine : pas plus d'une exécution toutes les 15 minutes. */
export const MIN_INTERVAL_MINUTES = 15;

/** Au-delà, une recherche d'échéance abandonne (le 29 février revient au plus tard dans 8 ans). */
const MAX_SEARCH_DAYS = 366 * 9;

export interface TimeOfDay {
  readonly hour: number;
  readonly minute: number;
}

/**
 * Quand une routine s'exécute. Les heures sont des heures murales du fuseau de la routine ; `once.at`
 * est un instant (ms epoch). Jours de la semaine : 0 = dimanche … 6 = samedi. Le jour d'un planning
 * mensuel dépasse la longueur du mois : l'exécution a lieu le dernier jour du mois (le 31 donne
 * « fin de mois »). Une expression cron, elle, saute les mois qui n'ont pas ce jour.
 */
export type RoutineSchedule =
  | { readonly kind: "once"; readonly at: number }
  | { readonly kind: "daily"; readonly time: TimeOfDay }
  | { readonly kind: "weekly"; readonly days: readonly number[]; readonly time: TimeOfDay }
  | { readonly kind: "monthly"; readonly dayOfMonth: number; readonly time: TimeOfDay }
  | { readonly kind: "cron"; readonly expression: string };

const refuse = (message: string): Result<never, OrganisationError> => invalid("schedule", message);

const isInteger = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function validateTime(time: TimeOfDay | undefined): Result<TimeOfDay, OrganisationError> {
  if (!time || !isInteger(time.hour, 0, 23) || !isInteger(time.minute, 0, 59)) {
    return refuse("L'heure doit être comprise entre 0:00 et 23:59.");
  }
  return ok({ hour: time.hour, minute: time.minute });
}

/**
 * Valide et normalise un planning : heures et jours dans leurs bornes, jours de la semaine triés et
 * sans doublon, expression cron lisible et jamais plus fréquente que `MIN_INTERVAL_MINUTES`.
 */
export function validateSchedule(
  schedule: RoutineSchedule,
): Result<RoutineSchedule, OrganisationError> {
  switch (schedule.kind) {
    case "once":
      return Number.isSafeInteger(schedule.at) && schedule.at > 0
        ? ok({ kind: "once", at: schedule.at })
        : refuse("La date d'exécution est invalide.");
    case "daily": {
      const time = validateTime(schedule.time);
      return time.ok ? ok({ kind: "daily", time: time.value }) : time;
    }
    case "weekly": {
      const time = validateTime(schedule.time);
      if (!time.ok) return time;
      const days = Array.isArray(schedule.days) ? schedule.days : [];
      if (days.length === 0 || !days.every((day) => isInteger(day, 0, 6))) {
        return refuse("Choisissez au moins un jour de la semaine (0 = dimanche à 6 = samedi).");
      }
      return ok({
        kind: "weekly",
        days: [...new Set(days)].sort((a, b) => a - b),
        time: time.value,
      });
    }
    case "monthly": {
      const time = validateTime(schedule.time);
      if (!time.ok) return time;
      if (!isInteger(schedule.dayOfMonth, 1, 31)) {
        return refuse("Le jour du mois doit être compris entre 1 et 31.");
      }
      return ok({ kind: "monthly", dayOfMonth: schedule.dayOfMonth, time: time.value });
    }
    case "cron": {
      if (typeof schedule.expression !== "string") return refuse("Expression cron invalide.");
      const cron = parseCron(schedule.expression);
      if (!cron.ok) return cron;
      if (cronMinGapMinutes(cron.value) < MIN_INTERVAL_MINUTES) {
        return refuse(
          `Une routine ne peut pas s'exécuter plus d'une fois toutes les ${MIN_INTERVAL_MINUTES} minutes.`,
        );
      }
      return ok({ kind: "cron", expression: schedule.expression.trim().split(/\s+/).join(" ") });
    }
    default:
      return refuse("Type de planning inconnu.");
  }
}

interface DayPlan {
  readonly matches: (date: LocalDate) => boolean;
  readonly minutesOfDay: readonly number[];
}

function dayPlan(schedule: Exclude<RoutineSchedule, { kind: "once" }>): DayPlan {
  const at = (time: TimeOfDay) => [time.hour * 60 + time.minute];
  switch (schedule.kind) {
    case "daily":
      return { matches: () => true, minutesOfDay: at(schedule.time) };
    case "weekly":
      return {
        matches: (date) => schedule.days.includes(weekdayOf(date)),
        minutesOfDay: at(schedule.time),
      };
    case "monthly":
      return {
        matches: (date) =>
          date.day === Math.min(schedule.dayOfMonth, daysInMonth(date.year, date.month)),
        minutesOfDay: at(schedule.time),
      };
    case "cron": {
      // Une expression enregistrée a été validée ; une expression illisible n'a aucune échéance.
      const parsed = parseCron(schedule.expression);
      const fields: CronFields | null = parsed.ok ? parsed.value : null;
      return {
        matches: (date) => fields !== null && cronMatchesDate(fields, date),
        minutesOfDay: fields === null ? [] : cronMinutesOfDay(fields),
      };
    }
  }
}

/**
 * Les `limit` prochaines échéances strictement après `after` (et au plus `until`, si fourni), dans
 * l'ordre. On énumère les heures murales du fuseau jour par jour ; chacune est convertie en instant
 * (voir `resolveLocal` : heure inexistante décalée, heure répétée comptée une fois) et une échéance
 * jamais ne précède ni n'égale la précédente.
 */
export function scheduleOccurrences(
  schedule: RoutineSchedule,
  timeZone: string,
  after: number,
  limit: number,
  until: number | null,
): number[] {
  if (limit <= 0) return [];
  const within = (instant: number) => until === null || instant <= until;
  if (schedule.kind === "once") {
    return schedule.at > after && within(schedule.at) ? [schedule.at] : [];
  }
  const plan = dayPlan(schedule);
  const found: number[] = [];
  let last = after;
  let date = localDateOf(after, timeZone);
  for (
    let day = 0;
    day < MAX_SEARCH_DAYS && found.length < limit;
    day += 1, date = addDays(date, 1)
  ) {
    if (!plan.matches(date)) continue;
    const resolve = resolveLocalDay(date, timeZone);
    for (const minute of plan.minutesOfDay) {
      const instant = resolve(minute);
      if (instant <= last) continue;
      if (!within(instant)) return found;
      found.push(instant);
      last = instant;
      if (found.length >= limit) break;
    }
  }
  return found;
}
