import type { RoutineSchedule, TimeOfDay } from "../domain/routine-schedule";
import { zonedParts } from "../domain/routine-time";

// Libellés de dates des routines : toujours lus dans le fuseau de la routine (jamais celui de la
// machine), avec le calcul de fuseau du domaine.

export const DAY_NAMES = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
] as const;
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

/** « 8:00 », « 18:05 » : l'heure sans zéro initial, comme le résumé du planning. */
export const wallClock = ({ hour, minute }: TimeOfDay): string =>
  `${hour}:${String(minute).padStart(2, "0")}`;

/** « lundi 14 décembre » (avec l'année quand ce n'est pas celle de `now`), dans le fuseau. */
export function dayLabel(instant: number, timeZone: string, now: number): string {
  const at = zonedParts(instant, timeZone);
  const day = at.day === 1 ? "1er" : String(at.day);
  const year = at.year === zonedParts(now, timeZone).year ? "" : ` ${at.year}`;
  return `${DAY_NAMES[at.weekday]} ${day} ${MONTH_NAMES[at.month - 1]}${year}`;
}

/** « lundi 14 décembre à 8:00 » : une exécution, à l'heure murale du fuseau de la routine. */
export function runLabel(instant: number, timeZone: string, now: number): string {
  return `${dayLabel(instant, timeZone, now)} à ${wallClock(zonedParts(instant, timeZone))}`;
}

/**
 * Résumé du planning tel qu'il s'affiche : celui du domaine, sauf pour un planning avancé, où l'on
 * écrit « Réglage avancé » (le mot « cron » reste dans le seul réglage de l'expression).
 */
export function displaySummary(schedule: RoutineSchedule, summary: string): string {
  return schedule.kind === "cron" ? `Réglage avancé : ${schedule.expression}` : summary;
}
