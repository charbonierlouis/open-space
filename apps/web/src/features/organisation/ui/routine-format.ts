import type { RoutineSchedule, TimeOfDay } from "../domain/routine-schedule";
import { isValidTimeZone, zonedParts } from "../domain/routine-time";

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

const SHORT_DAYS = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];
const SHORT_MONTHS = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juil.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
];

/** « Lun. 30 nov., 8:00 » : la date courte d'une exécution dans un tableau. */
export function shortRunLabel(instant: number, timeZone: string): string {
  const at = zonedParts(instant, timeZone);
  const day = at.day === 1 ? "1er" : String(at.day);
  return `${SHORT_DAYS[at.weekday]} ${day} ${SHORT_MONTHS[at.month - 1]}, ${wallClock(at)}`;
}

/** Décalage du fuseau à cet instant, « UTC+1 », « UTC+5:30 », « UTC ». */
function offsetLabel(instant: number, timeZone: string): string {
  const at = zonedParts(instant, timeZone);
  const wall = Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute);
  const minutes = Math.round((wall - Math.floor(instant / 60_000) * 60_000) / 60_000);
  if (minutes === 0) return "UTC";
  const sign = minutes > 0 ? "+" : "-";
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  return `UTC${sign}${hours}${rest === 0 ? "" : `:${String(rest).padStart(2, "0")}`}`;
}

/** « Paris (UTC+1) » : un fuseau lisible, avec son décalage à l'instant donné. */
export function timeZoneLabel(timeZone: string, instant: number): string {
  const offset = offsetLabel(instant, timeZone);
  const city = (timeZone.split("/").at(-1) ?? timeZone).replaceAll("_", " ");
  return offset === "UTC" && city === "UTC" ? "UTC" : `${city} (${offset})`;
}

/** Les fuseaux du réglage : libellé lisible, valeur IANA, triés ; le fuseau actuel y figure toujours. */
export function timeZoneOptions(
  zones: readonly string[],
  current: string,
  instant: number,
): { value: string; label: string }[] {
  const all = zones.includes(current) || !isValidTimeZone(current) ? zones : [...zones, current];
  return all
    .map((value) => ({ value, label: timeZoneLabel(value, instant) }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
}
