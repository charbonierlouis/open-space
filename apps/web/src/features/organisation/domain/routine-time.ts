// Calendrier et fuseaux horaires des routines (#122) : fonctions pures sur des instants (ms epoch)
// et des dates « murales » (celles que l'on lit sur l'horloge d'un fuseau IANA). Seule `Intl`
// (intégrée à Node et aux navigateurs, base de fuseaux incluse) est utilisée : aucune bibliothèque
// dans le domaine, et le même code sert le serveur et l'aperçu du navigateur.

/** Date du calendrier, sans fuseau : `month` de 1 à 12. */
export interface LocalDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Heure murale d'un instant dans un fuseau ; `weekday` : 0 = dimanche. */
export interface ZonedParts extends LocalDate {
  readonly hour: number;
  readonly minute: number;
  readonly weekday: number;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MAX_TIME_ZONE_LENGTH = 64;
const TIME_ZONE_SHAPE = /^[A-Za-z][A-Za-z0-9_+\-/]*$/;

/**
 * Formateurs des seuls fuseaux VALIDES (un fuseau refusé n'est jamais mémorisé : une entrée
 * hostile ne peut pas faire grossir la table) ; la table est de toute façon plafonnée, car la
 * clé est la saisie telle quelle (`europe/paris` et `Europe/Paris` : deux entrées).
 */
const MAX_CACHED_ZONES = 256;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat | null {
  const cached = formatters.get(timeZone);
  if (cached !== undefined) return cached;
  if (timeZone.length > MAX_TIME_ZONE_LENGTH || !TIME_ZONE_SHAPE.test(timeZone)) return null;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
  } catch {
    return null;
  }
  if (formatters.size >= MAX_CACHED_ZONES) formatters.clear();
  formatters.set(timeZone, formatter);
  return formatter;
}

/** Fuseau IANA connu de la plateforme (`Europe/Paris`, `UTC`…) ; jamais d'exception. */
export const isValidTimeZone = (timeZone: string): boolean => formatterFor(timeZone) !== null;

/**
 * Nom canonique d'un fuseau (`europe/paris` → `Europe/Paris`), ou `null` s'il est inconnu. C'est ce
 * nom qu'on enregistre : une seule graphie par fuseau en base et dans les comparaisons.
 */
export function canonicalTimeZone(timeZone: string): string | null {
  const formatter = formatterFor(timeZone);
  return formatter ? formatter.resolvedOptions().timeZone : null;
}

const WEEKDAYS: Readonly<Record<string, number>> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Heure murale de `instant` dans `timeZone` (à la minute). Le fuseau doit être valide. */
export function zonedParts(instant: number, timeZone: string): ZonedParts {
  const formatter = formatterFor(timeZone);
  if (!formatter) throw new RangeError(`Fuseau horaire inconnu : ${timeZone}`);
  const values: Record<string, string> = {};
  for (const part of formatter.formatToParts(instant)) values[part.type] = part.value;
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    // Certaines versions de la plateforme écrivent « 24 » pour minuit.
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    weekday: WEEKDAYS[values.weekday ?? ""] ?? 0,
  };
}

/** Décalage du fuseau par rapport à UTC à cet instant, en minutes (Paris l'été : 120). */
function offsetMinutes(instant: number, timeZone: string): number {
  const parts = zonedParts(instant, timeZone);
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return (wall - Math.floor(instant / MINUTE_MS) * MINUTE_MS) / MINUTE_MS;
}

export const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Jour de la semaine d'une date du calendrier (0 = dimanche). */
export const weekdayOf = ({ year, month, day }: LocalDate): number =>
  new Date(Date.UTC(year, month - 1, day)).getUTCDay();

export function addDays({ year, month, day }: LocalDate, days: number): LocalDate {
  const moved = new Date(Date.UTC(year, month - 1, day + days));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

/**
 * Instant d'une heure murale (`minuteOfDay` : minutes depuis minuit), dans `timeZone`.
 *  - heure ordinaire : l'instant correspondant ;
 *  - heure inexistante (passage à l'heure d'été) : l'instant du changement, soit la première heure
 *    valide (2 h 30 devient 3 h 00) ;
 *  - heure qui existe deux fois (retour à l'heure d'hiver) : la première occurrence, pour qu'une
 *    échéance ne s'exécute qu'une fois.
 */
export function resolveLocal(date: LocalDate, minuteOfDay: number, timeZone: string): number {
  return resolveLocalDay(date, timeZone)(minuteOfDay);
}

/**
 * Comme `resolveLocal`, pour toutes les heures d'une même date : les décalages du fuseau autour de
 * la date ne sont cherchés qu'une fois (cas courant : aucun changement d'heure ce jour-là).
 */
export function resolveLocalDay(
  date: LocalDate,
  timeZone: string,
): (minuteOfDay: number) => number {
  const midnight = Date.UTC(date.year, date.month - 1, date.day);
  const hour = 60 * MINUTE_MS;
  const offset = offsetMinutes(midnight - 36 * hour, timeZone);
  // Les heures de cette date tombent entre midnight - 14 h et midnight + 36 h : un décalage
  // identique aux deux bouts et au milieu signale un jour sans changement d'heure.
  const steady =
    offset === offsetMinutes(midnight + 12 * hour, timeZone) &&
    offset === offsetMinutes(midnight + 60 * hour, timeZone);
  if (steady) return (minuteOfDay) => midnight + minuteOfDay * MINUTE_MS - offset * MINUTE_MS;
  return (minuteOfDay) => resolveSlow(midnight + minuteOfDay * MINUTE_MS, timeZone);
}

/** Cas d'un jour de changement d'heure : cherche les instants candidats un par un. */
function resolveSlow(wall: number, timeZone: string): number {
  const before = offsetMinutes(wall - 36 * 60 * MINUTE_MS, timeZone);
  const after = offsetMinutes(wall + 36 * 60 * MINUTE_MS, timeZone);
  if (before === after) return wall - before * MINUTE_MS;
  const valid = [before, after]
    .map((offset) => wall - offset * MINUTE_MS)
    .filter((instant) => offsetMinutes(instant, timeZone) === (wall - instant) / MINUTE_MS)
    .sort((a, b) => a - b);
  if (valid.length > 0) return valid[0] as number;
  // Heure inexistante : le changement a lieu entre ces deux bornes (minute près, dichotomie).
  let low = wall - Math.max(before, after) * MINUTE_MS;
  let high = wall - Math.min(before, after) * MINUTE_MS;
  const offsetBefore = offsetMinutes(low, timeZone);
  while (high - low > MINUTE_MS) {
    const middle = low + Math.floor((high - low) / 2 / MINUTE_MS) * MINUTE_MS;
    if (offsetMinutes(middle, timeZone) === offsetBefore) low = middle;
    else high = middle;
  }
  return high;
}

/** Date murale d'un instant dans un fuseau (raccourci de `zonedParts`). */
export const localDateOf = (instant: number, timeZone: string): LocalDate => {
  const { year, month, day } = zonedParts(instant, timeZone);
  return { year, month, day };
};

export { DAY_MS, MINUTE_MS };
