import type { Id } from "@open-space/shared/domain";
import type { RoutineChanges, RoutineRequest } from "../application/routine-api";
import { err, ok, type Result } from "../domain/result";
import {
  createRoutine,
  nextOccurrences,
  reviseRoutine,
  type MissedPolicy,
  type Routine,
  type RoutineAssignee,
  type RoutineDraft,
} from "../domain/routine";
import type { RoutineSchedule } from "../domain/routine-schedule";
import {
  estimateRunsPerWeek,
  approximateTimeLabel,
  isCostly,
  summarizeSchedule,
} from "../domain/routine-summary";
import { endOfLocalDay } from "../domain/routine-day";
import {
  addDays,
  isValidTimeZone,
  localDateOf,
  resolveLocal,
  zonedParts,
} from "../domain/routine-time";
import { displaySummary, runLabel } from "./routine-format";
import type { WorkflowOption } from "./routine-workflow-options";
import { agentLabel } from "./task-assign-view";

// Modèle de vue du formulaire d'une routine (#122) : la saisie (chaînes de champs) est traduite en
// demande, puis vérifiée par les fonctions du domaine (`createRoutine`, `reviseRoutine`) — aucune
// règle n'est recopiée ici. L'aperçu des prochaines exécutions utilise `nextOccurrences`, donc les
// mêmes échéances que le serveur, changements d'heure compris.

export type ScheduleChoice = RoutineSchedule["kind"];
export type AssigneeChoice = RoutineAssignee["kind"];

export const SCHEDULE_CHOICES: readonly { value: ScheduleChoice; label: string }[] = [
  { value: "once", label: "Une fois" },
  { value: "daily", label: "Chaque jour" },
  { value: "weekly", label: "Chaque semaine" },
  { value: "monthly", label: "Chaque mois" },
  { value: "cron", label: "Avancé" },
];

/** La première question (#235) : une tâche (un agent ou le CEO), ou un workflow. Déduit du destinataire. */
export type RoutineMode = "task" | "workflow";

export const ROUTINE_MODE_LEGEND = "Que doit faire la routine ?";
export const ROUTINE_MODE_CHOICES: readonly {
  value: RoutineMode;
  label: string;
  detail: string;
}[] = [
  {
    value: "task",
    label: "Confier une tâche",
    detail: "Un agent ou le CEO exécute la consigne.",
  },
  {
    value: "workflow",
    label: "Lancer un workflow",
    detail: "Plusieurs agents enchaînent des étapes.",
  },
];

/** Lundi d'abord (affichage français) ; `value` est l'indice du planning (0 = dimanche). */
export const WEEKDAY_CHOICES: readonly { value: number; label: string; name: string }[] = [
  { value: 1, label: "Lun.", name: "lundi" },
  { value: 2, label: "Mar.", name: "mardi" },
  { value: 3, label: "Mer.", name: "mercredi" },
  { value: 4, label: "Jeu.", name: "jeudi" },
  { value: 5, label: "Ven.", name: "vendredi" },
  { value: 6, label: "Sam.", name: "samedi" },
  { value: 0, label: "Dim.", name: "dimanche" },
];

export const MISSED_POLICY_CHOICES: readonly {
  value: MissedPolicy;
  label: string;
  detail: string;
}[] = [
  {
    value: "run_once",
    label: "La lancer une fois au retour",
    detail: "Même si plusieurs exécutions ont été manquées, une seule est lancée.",
  },
  {
    value: "skip",
    label: "L'ignorer jusqu'à la prochaine fois",
    detail: "Les exécutions manquées ne sont pas rattrapées.",
  },
];

/** Saisie d'une routine : les champs tels que le formulaire les tient (chaînes pour les saisies). */
export interface RoutineFormValues {
  readonly title: string;
  readonly description: string;
  /** Bureau choisi (utile pour un workflow ; sinon celui de l'agent ou du CEO). */
  readonly officeId: Id;
  readonly assignee: AssigneeChoice;
  readonly agentId: Id;
  readonly workflowId: string;
  readonly scheduleKind: ScheduleChoice;
  /** « 2026-12-14 » (exécution unique). */
  readonly date: string;
  /** « 08:00 » (heure murale du fuseau). */
  readonly time: string;
  /** Jours de la semaine (0 = dimanche). */
  readonly days: readonly number[];
  readonly dayOfMonth: string;
  readonly cron: string;
  readonly timeZone: string;
  /** « 2027-06-30 » : dernière journée d'exécution ; vide : sans fin. */
  readonly endDate: string;
  readonly missedPolicy: MissedPolicy;
}

/** Ce que le formulaire sait du reste de l'entreprise et de l'instant présent. */
export interface RoutineFormContext {
  readonly now: number;
  readonly agents: readonly {
    readonly id: Id;
    readonly name: string;
    readonly role: string;
    readonly officeId: Id;
  }[];
  /** Bureau du CEO, quand il existe. */
  readonly ceoOfficeId: Id | null;
  /** Les workflows de l'entreprise ; absent ou `null` tant que la liste n'est pas connue. */
  readonly workflows?: readonly WorkflowOption[] | null;
  /** La routine modifiée ; `null` pour une création. */
  readonly existing: Routine | null;
}

export type RoutineFormField =
  | "title"
  | "description"
  | "officeId"
  | "assignee"
  | "schedule"
  | "timeZone"
  | "endsAt"
  | "missedPolicy"
  | "form";
export type RoutineFormErrors = Partial<Record<RoutineFormField, string>>;

const FIELDS: readonly RoutineFormField[] = [
  "title",
  "description",
  "officeId",
  "assignee",
  "schedule",
  "timeZone",
  "endsAt",
  "missedPolicy",
];
export const isFormField = (field: string | undefined): field is RoutineFormField =>
  FIELDS.some((candidate) => candidate === field);

const pad = (value: number): string => String(value).padStart(2, "0");
const dateInput = ({ year, month, day }: { year: number; month: number; day: number }): string =>
  `${year}-${pad(month)}-${pad(day)}`;

/** Demain, au format du champ date, dans le fuseau. */
const tomorrow = (now: number, timeZone: string): string =>
  dateInput(addDays(localDateOf(now, timeZone), 1));

/** Valeurs proposées à la création : « chaque lundi à 8:00 », sans fin, dans le fuseau donné. */
export function emptyRoutineForm({
  now,
  timeZone,
  officeId,
}: {
  now: number;
  timeZone: string;
  officeId: Id;
}): RoutineFormValues {
  return {
    title: "",
    description: "",
    officeId,
    assignee: "agent",
    agentId: "",
    workflowId: "",
    scheduleKind: "weekly",
    date: isValidTimeZone(timeZone) ? tomorrow(now, timeZone) : "",
    time: "08:00",
    days: [1],
    dayOfMonth: "1",
    cron: "",
    timeZone,
    endDate: "",
    missedPolicy: "run_once",
  };
}

/** Choisit un autre type de planning ; « Une fois » propose demain si aucune date n'est saisie. */
export function withScheduleKind(
  values: RoutineFormValues,
  scheduleKind: ScheduleChoice,
  now: number,
): RoutineFormValues {
  const date =
    scheduleKind === "once" && values.date === "" && isValidTimeZone(values.timeZone)
      ? tomorrow(now, values.timeZone)
      : values.date;
  return { ...values, scheduleKind, date };
}

/** Ajoute ou retire un jour de la semaine (liste triée). */
export const toggleDay = (days: readonly number[], day: number): number[] =>
  days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);

/** Relit une routine existante dans le formulaire. */
export function formFromRoutine(routine: Routine): RoutineFormValues {
  const { schedule, timeZone } = routine;
  const base = emptyRoutineForm({ now: routine.createdAt, timeZone, officeId: routine.officeId });
  const clock = (hour: number, minute: number) => `${pad(hour)}:${pad(minute)}`;
  const withSchedule = ((): Partial<RoutineFormValues> => {
    switch (schedule.kind) {
      case "once": {
        const at = zonedParts(schedule.at, timeZone);
        return { scheduleKind: "once", date: dateInput(at), time: clock(at.hour, at.minute) };
      }
      case "daily":
        return { scheduleKind: "daily", time: clock(schedule.time.hour, schedule.time.minute) };
      case "weekly":
        return {
          scheduleKind: "weekly",
          days: [...schedule.days],
          time: clock(schedule.time.hour, schedule.time.minute),
        };
      case "monthly":
        return {
          scheduleKind: "monthly",
          dayOfMonth: String(schedule.dayOfMonth),
          time: clock(schedule.time.hour, schedule.time.minute),
        };
      case "cron":
        return { scheduleKind: "cron", cron: schedule.expression };
    }
  })();
  const { assignee } = routine;
  return {
    ...base,
    ...withSchedule,
    title: routine.title,
    description: routine.description,
    assignee: assignee.kind,
    agentId: assignee.kind === "agent" ? assignee.agentId : "",
    workflowId: assignee.kind === "workflow" ? assignee.workflowId : "",
    endDate: routine.endsAt === null ? "" : dateInput(localDateOf(routine.endsAt, timeZone)),
    missedPolicy: routine.missedPolicy,
  };
}

// --- Saisie → planning -------------------------------------------------------------------------------

const TIME_INPUT = /^(\d{1,2}):(\d{2})$/;
const DATE_INPUT = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseTime(input: string): { hour: number; minute: number } | null {
  const match = TIME_INPUT.exec(input.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

function parseDate(input: string): { year: number; month: number; day: number } | null {
  const match = DATE_INPUT.exec(input.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
  const real = new Date(Date.UTC(year, month - 1, day));
  const valid = real.getUTCMonth() === month - 1 && real.getUTCDate() === day;
  return valid ? { year, month, day } : null;
}

/** Le planning saisi, ou ce qu'il manque (jamais une règle métier : seulement « la saisie est lisible »). */
function parseSchedule(values: RoutineFormValues): Result<RoutineSchedule, string> {
  const time = parseTime(values.time);
  const needsTime = values.scheduleKind !== "cron";
  if (needsTime && time === null) return err("Choisissez l'heure de l'exécution.");
  const at = time ?? { hour: 0, minute: 0 };
  switch (values.scheduleKind) {
    case "once": {
      const date = parseDate(values.date);
      if (date === null) return err("Choisissez la date de l'exécution.");
      if (!isValidTimeZone(values.timeZone)) return err("Choisissez un fuseau horaire connu.");
      return ok({
        kind: "once",
        at: resolveLocal(date, at.hour * 60 + at.minute, values.timeZone),
      });
    }
    case "daily":
      return ok({ kind: "daily", time: at });
    case "weekly":
      return values.days.length === 0
        ? err("Choisissez au moins un jour de la semaine.")
        : ok({ kind: "weekly", days: [...values.days], time: at });
    case "monthly": {
      const dayOfMonth = Number(values.dayOfMonth);
      return values.dayOfMonth.trim() === "" || !Number.isInteger(dayOfMonth)
        ? err("Choisissez le jour du mois (de 1 à 31).")
        : ok({ kind: "monthly", dayOfMonth, time: at });
    }
    case "cron":
      return ok({ kind: "cron", expression: values.cron.trim() });
  }
}

/** Dernière échéance possible : la fin du jour choisi, dans le fuseau (règle du domaine). */
function parseEnd(values: RoutineFormValues): Result<number | null, string> {
  if (values.endDate.trim() === "") return ok(null);
  const date = parseDate(values.endDate);
  if (date === null) return err("Choisissez une date de fin valide, ou laissez le champ vide.");
  if (!isValidTimeZone(values.timeZone)) return ok(null);
  return ok(endOfLocalDay(date, values.timeZone));
}

const PLACEHOLDER_SCHEDULE: RoutineSchedule = { kind: "daily", time: { hour: 0, minute: 0 } };

/** Bureau de la routine pour le domaine : celui de l'agent ou du CEO, sinon le bureau choisi. */
function officeOf(values: RoutineFormValues, context: RoutineFormContext): Id {
  if (values.assignee === "agent") {
    return context.agents.find((agent) => agent.id === values.agentId)?.officeId ?? values.officeId;
  }
  if (values.assignee === "ceo") return context.ceoOfficeId ?? values.officeId;
  return values.officeId;
}

function assigneeOf(values: RoutineFormValues): RoutineAssignee {
  switch (values.assignee) {
    case "agent":
      return { kind: "agent", agentId: values.agentId };
    case "ceo":
      return { kind: "ceo" };
    case "workflow":
      return { kind: "workflow", workflowId: values.workflowId };
  }
}

/** Ce qui a changé par rapport à la routine existante (une modification ne renvoie que cela). */
export function routineChanges(existing: Routine, request: RoutineRequest): RoutineChanges {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const changes: { -readonly [K in keyof RoutineChanges]: RoutineChanges[K] } = {};
  if (request.title !== existing.title) changes.title = request.title;
  if (request.description !== existing.description) changes.description = request.description;
  if (!same(request.assignee, existing.assignee)) changes.assignee = request.assignee;
  if (!same(request.schedule, existing.schedule)) changes.schedule = request.schedule;
  if (request.timeZone !== existing.timeZone) changes.timeZone = request.timeZone;
  if (request.endsAt !== existing.endsAt) changes.endsAt = request.endsAt;
  if (request.missedPolicy !== existing.missedPolicy) changes.missedPolicy = request.missedPolicy;
  if (
    request.officeId !== undefined &&
    (changes.assignee !== undefined || request.officeId !== existing.officeId)
  ) {
    changes.officeId = request.officeId;
  }
  return changes;
}

export interface CheckedRoutine {
  /** Ce qui part à l'API (valeurs normalisées par le domaine : titre rogné, jours triés…). */
  readonly request: RoutineRequest;
  /** La routine telle que le domaine la crée ou la modifie (échéances, résumé, aperçu). */
  readonly routine: Routine;
}

/**
 * Vérifie le formulaire. La saisie illisible (heure vide, aucun jour…) est signalée ici ; tout le
 * reste (titre, fuseau, fréquence minimale, fin, date passée…) l'est par le domaine, avec ses
 * messages, placés sur le champ concerné.
 */
export function checkRoutineForm(
  values: RoutineFormValues,
  context: RoutineFormContext,
): Result<CheckedRoutine, RoutineFormErrors> {
  const errors: RoutineFormErrors = {};
  const schedule = parseSchedule(values);
  if (!schedule.ok) errors.schedule = schedule.error;
  const end = parseEnd(values);
  if (!end.ok) errors.endsAt = end.error;
  if (values.assignee === "workflow" && values.workflowId.trim() !== "" && values.officeId === "") {
    errors.officeId = "Choisissez le bureau où créer les tâches du workflow.";
  }
  const workflowRefusal = refusedWorkflow(values, context);
  if (workflowRefusal !== null) errors.assignee = workflowRefusal;
  // Une saisie illisible est remplacée par une valeur neutre, pour que le domaine juge le reste.
  const draft: RoutineDraft = {
    title: values.title,
    description: values.description,
    officeId: officeOf(values, context),
    assignee: assigneeOf(values),
    schedule: schedule.ok ? schedule.value : PLACEHOLDER_SCHEDULE,
    timeZone: values.timeZone,
    endsAt: end.ok ? end.value : null,
    missedPolicy: values.missedPolicy,
  };
  const checked = validate(draft, context);
  if (!checked.ok) {
    const { error } = checked;
    const field =
      "field" in error && isFormField(error.field) ? error.field : ("form" as RoutineFormField);
    // Un refus du domaine ne remplace pas ce que la saisie a déjà signalé sur ce champ.
    if (errors[field] === undefined) errors[field] = error.message;
  }
  if (!checked.ok || Object.keys(errors).length > 0) return err(errors);
  const { routine } = checked.value;
  const request: RoutineRequest = {
    title: routine.title,
    description: routine.description,
    assignee: routine.assignee,
    schedule: routine.schedule,
    timeZone: routine.timeZone,
    endsAt: routine.endsAt,
    missedPolicy: routine.missedPolicy,
    ...(routine.assignee.kind === "workflow" ? { officeId: values.officeId } : {}),
  };
  return ok({ request, routine });
}

/** Un workflow à réparer, à dupliquer ou supprimé ne s'enregistre pas ; `null` : rien à redire. */
function refusedWorkflow(values: RoutineFormValues, { workflows }: RoutineFormContext) {
  if (values.assignee !== "workflow" || values.workflowId === "" || !workflows) return null;
  const option = workflows.find((candidate) => candidate.id === values.workflowId);
  return option
    ? (option.problem?.block ?? null)
    : "Ce workflow n'existe plus : choisissez-en un autre.";
}

function validate(draft: RoutineDraft, context: RoutineFormContext) {
  const { existing, now } = context;
  if (existing === null) {
    const created = createRoutine({ id: "nouvelle-routine", now }, draft);
    return created.ok ? ok({ routine: created.value }) : created;
  }
  // Une routine existante ne revalide que ce qui change : une exécution unique passée reste modifiable.
  const request: RoutineRequest = {
    title: draft.title,
    description: draft.description,
    assignee: draft.assignee,
    schedule: draft.schedule,
    timeZone: draft.timeZone,
    endsAt: draft.endsAt ?? null,
    missedPolicy: draft.missedPolicy ?? "run_once",
    officeId: draft.officeId,
  };
  const revised = reviseRoutine(existing, routineChanges(existing, request), now);
  return revised.ok ? ok({ routine: revised.value }) : revised;
}

// --- Aperçu ------------------------------------------------------------------------------------------

/** Combien d'exécutions à venir l'aperçu montre. */
export const PREVIEW_RUN_COUNT = 3;

export interface PreviewRun {
  /** L'instant (ms epoch) calculé par le domaine. */
  readonly at: number;
  /** « lundi 14 décembre à 8:00 », à l'heure murale du fuseau. */
  readonly label: string;
}

export type RoutinePreview =
  | {
      readonly status: "ready";
      readonly summary: string;
      /** « vers 8:00 » ; `null` pour le réglage avancé. */
      readonly approximateTime: string | null;
      readonly runs: readonly PreviewRun[];
      readonly cost: { readonly text: string; readonly alert: string | null };
    }
  | { readonly status: "incomplete"; readonly message: string };

const COST_ALERT =
  "Plus d'une exécution par heure : chacune consomme des crédits Claude. Espacez-les si ce n'est pas voulu.";

export function costOf(runsPerWeek: number, schedule: RoutineSchedule) {
  const text =
    schedule.kind === "once"
      ? "Une seule exécution."
      : runsPerWeek < 1
        ? "Moins d'une exécution par semaine."
        : `Environ ${Math.round(runsPerWeek)} ${Math.round(runsPerWeek) > 1 ? "exécutions" : "exécution"} par semaine.`;
  return { text, alert: isCostly(runsPerWeek) ? COST_ALERT : null };
}

/**
 * Les prochaines exécutions pendant le réglage : seul le planning compte (le titre et le destinataire
 * ne sont pas encore saisis). Les échéances sont celles de `nextOccurrences`, donc celles du serveur.
 */
export function routinePreview(
  values: RoutineFormValues,
  context: RoutineFormContext,
): RoutinePreview {
  const neutral: RoutineFormValues = {
    ...values,
    title: "Aperçu",
    description: "",
    assignee: "ceo",
  };
  const checked = checkRoutineForm(neutral, context);
  if (!checked.ok) {
    const { schedule, timeZone, endsAt, form } = checked.error;
    return {
      status: "incomplete",
      message: schedule ?? timeZone ?? endsAt ?? form ?? "Réglage incomplet.",
    };
  }
  const { routine } = checked.value;
  const runsPerWeek = estimateRunsPerWeek(routine.schedule, routine.timeZone, context.now);
  return {
    status: "ready",
    summary: displaySummary(
      routine.schedule,
      summarizeSchedule(routine.schedule, routine.timeZone),
    ),
    approximateTime: approximateTimeLabel(routine.schedule, routine.timeZone),
    runs: nextOccurrences(routine, context.now, PREVIEW_RUN_COUNT).map((at) => ({
      at,
      label: runLabel(at, routine.timeZone, context.now),
    })),
    cost: costOf(runsPerWeek, routine.schedule),
  };
}

// --- « Que doit faire la routine ? » ------------------------------------------------------------------

export const routineMode = (values: Pick<RoutineFormValues, "assignee">): RoutineMode =>
  values.assignee === "workflow" ? "workflow" : "task";

/** Change de mode : seul le destinataire est à rechoisir, tout le reste de la saisie est gardé. */
export function withMode(values: RoutineFormValues, mode: RoutineMode): RoutineFormValues {
  if (routineMode(values) === mode) return values;
  return {
    ...values,
    assignee: mode === "workflow" ? "workflow" : "agent",
    agentId: "",
    workflowId: "",
  };
}

export const modeChangeNotice = (mode: RoutineMode): string =>
  `Le titre, la consigne et le planning sont conservés. ${
    mode === "workflow" ? "Choisissez le workflow à lancer." : "Choisissez à qui confier la tâche."
  }`;

export const descriptionField = (mode: RoutineMode): { label: string; hint: string | null } =>
  mode === "workflow"
    ? {
        label: "Consigne donnée à chaque étape",
        hint: "Chaque agent la reçoit, avec le travail de l'étape précédente.",
      }
    : { label: "Ce qu'il faut faire à chaque exécution", hint: null };

/** Le bureau d'un workflow : la tâche y naît, puis suit l'agent de chaque étape dans son bureau. */
export const WORKFLOW_OFFICE_HINT =
  "La tâche est créée dans ce bureau. Chaque étape se fait ensuite dans le bureau de son agent.";

// --- « Confier à » -----------------------------------------------------------------------------------

export const ASSIGNEE_HINT = "Les agents du bureau choisi, ou le CEO.";

type AgentRef = RoutineFormContext["agents"][number];

/**
 * Les choix de « Confier à » : les agents du bureau choisi, puis le CEO (s'il existe). La valeur est
 * `agent:<id>` ou `ceo`.
 */
export function assigneeOptions(
  values: RoutineFormValues,
  agents: readonly AgentRef[],
  hasCeo: boolean,
): { value: string; label: string }[] {
  return [
    ...agents
      .filter((agent) => agent.officeId === values.officeId)
      .map((agent) => ({ value: `agent:${agent.id}`, label: agentLabel(agent) })),
    ...(hasCeo ? [{ value: "ceo", label: "Le CEO" }] : []),
  ];
}

/** La valeur du choix « Confier à » ; vide : rien n'est choisi. */
export function assigneeValue(values: RoutineFormValues): string {
  if (values.assignee === "ceo") return "ceo";
  return values.agentId === "" ? "" : `agent:${values.agentId}`;
}

export function withAssignee(values: RoutineFormValues, value: string): RoutineFormValues {
  if (value === "ceo") return { ...values, assignee: "ceo", agentId: "", workflowId: "" };
  return { ...values, assignee: "agent", agentId: value.slice(6), workflowId: "" };
}

/** Change le bureau ; l'agent déjà choisi qui n'y travaille pas est retiré. */
export function withOffice(
  values: RoutineFormValues,
  officeId: Id,
  agents: readonly AgentRef[],
): RoutineFormValues {
  const stays =
    values.assignee !== "agent" ||
    agents.some((agent) => agent.id === values.agentId && agent.officeId === officeId);
  return { ...values, officeId, agentId: stays ? values.agentId : "" };
}

// --- Fin, politique, annonce -------------------------------------------------------------------------

export const END_CHOICES = [
  { value: "never", label: "Sans fin" },
  { value: "date", label: "Jusqu'à une date" },
] as const;
export type EndChoice = (typeof END_CHOICES)[number]["value"];

/** « Sans fin » efface la date de fin ; « Jusqu'à une date » en propose une (31 jours plus tard). */
export function withEndChoice(
  values: RoutineFormValues,
  choice: EndChoice,
  now: number,
): RoutineFormValues {
  if (choice === "never") return { ...values, endDate: "" };
  if (values.endDate !== "" || !isValidTimeZone(values.timeZone)) return values;
  return { ...values, endDate: dateInput(addDays(localDateOf(now, values.timeZone), 31)) };
}

/** « Si la précédente n'est pas finie » : l'unique option de la version 1, affichée sans réglage. */
export const PREVIOUS_RUN_POLICY = {
  legend: "Si la précédente n'est pas finie",
  label: "Ne pas en lancer une nouvelle",
  badge: "Recommandé",
} as const;

/** Ce que le lecteur d'écran annonce de l'aperçu : le résumé et la prochaine exécution, pas la liste. */
export function previewAnnouncement(preview: RoutinePreview): string {
  if (preview.status === "incomplete") return preview.message;
  const when = preview.approximateTime
    ? `${preview.summary}, ${preview.approximateTime}`
    : preview.summary;
  const next = preview.runs[0];
  return next
    ? `${when}. Prochaine exécution : ${next.label}.`
    : `${when}. Aucune exécution à venir.`;
}
