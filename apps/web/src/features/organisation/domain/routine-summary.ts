import {
  MIN_INTERVAL_MINUTES,
  scheduleOccurrences,
  type RoutineSchedule,
} from "./routine-schedule";
import type { TimeOfDay } from "./routine-schedule";
import { daysInMonth, zonedParts } from "./routine-time";

// Résumé du planning en français et estimation du coût d'une routine (#122) : fonctions pures,
// réutilisées par le formulaire du navigateur (aperçu pendant le réglage) et la liste des routines.

const DAY_MS = 24 * 60 * 60_000;

/** Lundi d'abord (affichage français) ; l'indice est celui du planning (0 = dimanche). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const DAY_NAMES = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const DAY_ABBREVIATIONS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MONTH_NAMES = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

/** « 8:00 », « 18:05 » (heure sans zéro initial). */
const clock = ({ hour, minute }: TimeOfDay): string => `${hour}:${String(minute).padStart(2, "0")}`;

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Résumé lisible du planning : « Chaque lundi à 8:00 », « Lun., mer., ven. à 9:00 »… */
export function summarizeSchedule(schedule: RoutineSchedule, timeZone: string): string {
  switch (schedule.kind) {
    case "once": {
      const at = zonedParts(schedule.at, timeZone);
      const day = at.day === 1 ? "1er" : String(at.day);
      return `Le ${day} ${MONTH_NAMES[at.month - 1]} ${at.year} à ${clock(at)}`;
    }
    case "daily":
      return `Chaque jour à ${clock(schedule.time)}`;
    case "weekly": {
      const days = WEEK_ORDER.filter((day) => schedule.days.includes(day));
      if (days.length === 7) return `Chaque jour à ${clock(schedule.time)}`;
      if (days.length === 1) {
        return `Chaque ${DAY_NAMES[days[0] as number]} à ${clock(schedule.time)}`;
      }
      const names = days.map((day) => DAY_ABBREVIATIONS[day]).join(", ");
      return `${capitalize(names)} à ${clock(schedule.time)}`;
    }
    case "monthly": {
      const day = schedule.dayOfMonth;
      const label = day === 1 ? "1er" : String(day);
      // Les mois plus courts (février : 28) s'exécutent leur dernier jour.
      const shortMonths = day > daysInMonth(2025, 2);
      const lastDay = shortMonths ? " (ou le dernier jour)" : "";
      return `Le ${label} de chaque mois${lastDay} à ${clock(schedule.time)}`;
    }
    case "cron":
      return `Expression cron : ${schedule.expression}`;
  }
}

/**
 * Granularité de la minute, avec un retard possible jusqu'au prochain appel de la répartition :
 * « vers 8:00 ». `null` pour une expression cron (plusieurs heures possibles).
 */
export function approximateTimeLabel(schedule: RoutineSchedule, timeZone: string): string | null {
  switch (schedule.kind) {
    case "once":
      return `vers ${clock(zonedParts(schedule.at, timeZone))}`;
    case "cron":
      return null;
    default:
      return `vers ${clock(schedule.time)}`;
  }
}

/** Exécutions par semaine en moyenne, mesurées sur les 28 jours suivant `from` (0 pour une seule exécution). */
export function estimateRunsPerWeek(
  schedule: RoutineSchedule,
  timeZone: string,
  from: number,
): number {
  if (schedule.kind === "once") return 0;
  const horizon = 28 * DAY_MS;
  const perDayCeiling = Math.ceil((24 * 60) / MIN_INTERVAL_MINUTES);
  const count = scheduleOccurrences(schedule, timeZone, from, 28 * perDayCeiling, from + horizon);
  return count.length / 4;
}

/** Au-delà d'une exécution par heure (168 par semaine), une alerte de coût s'affiche. */
export const COST_ALERT_RUNS_PER_WEEK = 24 * 7;
export const isCostly = (runsPerWeek: number): boolean => runsPerWeek > COST_ALERT_RUNS_PER_WEEK;
