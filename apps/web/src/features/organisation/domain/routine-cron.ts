import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { weekdayOf, type LocalDate } from "./routine-time";

// Expressions cron à cinq champs (« minute heure jour-du-mois mois jour-de-la-semaine »), le réglage
// avancé des routines (#122). Sous-ensemble volontairement strict : nombres, `*`, intervalles `a-b`,
// listes `a,b`, pas `*/n` ou `a-b/n`, noms de mois et de jours anglais abrégés. Ni `@daily`, ni `L`,
// ni `?`, ni secondes : tout ce qui n'est pas compris est refusé avec un message, jamais deviné.

export const MAX_CRON_LENGTH = 100;

export interface CronFields {
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly daysOfMonth: readonly number[];
  readonly months: readonly number[];
  /** 0 = dimanche (7 est lu comme 0). */
  readonly daysOfWeek: readonly number[];
  /** Champ jour-du-mois autre que `*` : avec le jour de la semaine, « l'un OU l'autre » (comme cron). */
  readonly domRestricted: boolean;
  readonly dowRestricted: boolean;
}

interface FieldSpec {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly names?: readonly string[];
  readonly firstName?: number;
}

const MONTH_NAMES = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const SPECS: readonly FieldSpec[] = [
  { label: "minute", min: 0, max: 59 },
  { label: "heure", min: 0, max: 23 },
  { label: "jour du mois", min: 1, max: 31 },
  { label: "mois", min: 1, max: 12, names: MONTH_NAMES, firstName: 1 },
  { label: "jour de la semaine", min: 0, max: 7, names: DAY_NAMES, firstName: 0 },
];

const refuse = (message: string): Result<never, OrganisationError> => invalid("schedule", message);

function readValue(token: string, spec: FieldSpec): number | null {
  if (/^\d{1,2}$/.test(token)) return Number(token);
  const index = spec.names?.indexOf(token.toLowerCase()) ?? -1;
  return index >= 0 ? index + (spec.firstName ?? 0) : null;
}

function parseField(raw: string, spec: FieldSpec): Result<number[], OrganisationError> {
  const values = new Set<number>();
  for (const item of raw.split(",")) {
    const [range = "", step, extra] = item.split("/");
    if (extra !== undefined || item === "") return refuse(`Champ « ${spec.label} » invalide.`);
    let stepSize = 1;
    if (step !== undefined) {
      if (!/^\d{1,3}$/.test(step) || Number(step) < 1) {
        return refuse(`Pas invalide dans le champ « ${spec.label} ».`);
      }
      stepSize = Number(step);
    }
    let first: number | null;
    let last: number | null;
    if (range === "*") {
      first = spec.min;
      last = spec.label === "jour de la semaine" ? 6 : spec.max;
    } else {
      const [from = "", to, more] = range.split("-");
      if (more !== undefined) return refuse(`Champ « ${spec.label} » invalide.`);
      first = readValue(from, spec);
      last = to === undefined ? (step === undefined ? first : spec.max) : readValue(to, spec);
    }
    if (first === null || last === null) return refuse(`Champ « ${spec.label} » invalide.`);
    if (first < spec.min || last > spec.max || first > last) {
      return refuse(`Champ « ${spec.label} » hors des bornes ${spec.min} à ${spec.max}.`);
    }
    for (let value = first; value <= last; value += stepSize) values.add(value);
  }
  return ok([...values].sort((a, b) => a - b));
}

/** Lit une expression cron ; l'erreur (`invalid`, champ `schedule`) dit ce qui ne va pas. */
export function parseCron(expression: string): Result<CronFields, OrganisationError> {
  if (expression.length > MAX_CRON_LENGTH) {
    return refuse(`L'expression cron ne doit pas dépasser ${MAX_CRON_LENGTH} caractères.`);
  }
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) {
    return refuse(
      "Une expression cron compte cinq champs : minute, heure, jour du mois, mois, jour de la semaine.",
    );
  }
  const parsed: number[][] = [];
  for (const [index, part] of parts.entries()) {
    const field = parseField(part, SPECS[index] as FieldSpec);
    if (!field.ok) return field;
    parsed.push(field.value);
  }
  const [minutes, hours, daysOfMonth, months, rawDaysOfWeek] = parsed as [
    number[],
    number[],
    number[],
    number[],
    number[],
  ];
  const daysOfWeek = [...new Set(rawDaysOfWeek.map((day) => day % 7))].sort((a, b) => a - b);
  return ok({
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    domRestricted: !(parts[2] ?? "").startsWith("*"),
    dowRestricted: !(parts[4] ?? "").startsWith("*"),
  });
}

/** La date correspond-elle aux champs jour, mois et jour de la semaine ? */
export function cronMatchesDate(fields: CronFields, date: LocalDate): boolean {
  if (!fields.months.includes(date.month)) return false;
  const dayOfMonth = fields.daysOfMonth.includes(date.day);
  const dayOfWeek = fields.daysOfWeek.includes(weekdayOf(date));
  if (fields.domRestricted && fields.dowRestricted) return dayOfMonth || dayOfWeek;
  return dayOfMonth && dayOfWeek;
}

/** Minutes depuis minuit des passages d'une journée, dans l'ordre. */
export function cronMinutesOfDay(fields: CronFields): number[] {
  return fields.hours.flatMap((hour) => fields.minutes.map((minute) => hour * 60 + minute));
}

/**
 * Plus petit écart, en minutes, entre deux passages (d'une même journée, ou de la fin d'une journée
 * au début de la suivante : l'écart est minoré, jamais surestimé).
 *
 * Tolérance assumée : l'écart est mesuré à l'heure MURALE. Le jour du passage à l'heure d'été, une
 * heure disparaît : `0,55 1,3 * * *` (écart mural de 65 minutes entre 1:55 et 3:00) ne laisse que
 * 5 minutes réelles ce jour-là. Le simuler demanderait de rejouer le calendrier de chaque fuseau
 * pour une dérive d'au plus une heure, une ou deux fois par an, sur une routine qui reste
 * limitée par la répartition (une tâche à la fois) : le garde-fou de coût reste correct en régime
 * normal (voir `docs/architecture.md`, « Routines »).
 */
export function cronMinGapMinutes(fields: CronFields): number {
  const times = cronMinutesOfDay(fields);
  let gap = (times[0] as number) + 24 * 60 - (times.at(-1) as number);
  for (let index = 1; index < times.length; index += 1) {
    gap = Math.min(gap, (times[index] as number) - (times[index - 1] as number));
  }
  return gap;
}
