import type { Id } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { Creation, Timestamps } from "./entity";
import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { scheduleOccurrences, validateSchedule, type RoutineSchedule } from "./routine-schedule";
import { DAY_MS, canonicalTimeZone } from "./routine-time";
import {
  createTask,
  isAwaitingAnswer,
  isBlockingFailure,
  validateTaskDraft,
  type Task,
  type TaskRoutineLink,
} from "./task";
import { isPaused } from "./task-pause";
import type { WorkflowProgress } from "./workflow-run";

// Routine (#122) : une tâche programmée ou répétée. Chaque exécution crée une tâche ordinaire, qui
// suit le parcours habituel (réservation, exécution, permissions, validation). L'agrégat ne porte
// que le planning et l'avancement (`nextDueAt`) ; les échéances se calculent par des fonctions pures.

/**
 * À qui confier chaque exécution : un agent (de `officeId`), le CEO (qui choisit ensuite, #88) ou un
 * workflow (#71, qui désigne lui-même les agents de ses étapes).
 */
export type RoutineAssignee =
  | { readonly kind: "agent"; readonly agentId: Id }
  | { readonly kind: "ceo" }
  | { readonly kind: "workflow"; readonly workflowId: string };

/**
 * Que faire d'une échéance arrivée alors que l'ordinateur était éteint (ou le site fermé) :
 * `run_once` la lance dès le retour, une seule fois même si plusieurs sont passées (par défaut) ;
 * `skip` l'ignore jusqu'à la prochaine.
 */
export type MissedPolicy = "run_once" | "skip";
export const MISSED_POLICIES: readonly MissedPolicy[] = ["run_once", "skip"];

export type RoutineStatus = "active" | "paused";

export interface Routine extends Timestamps {
  readonly id: Id;
  readonly title: string;
  /** Consigne : la description de chaque tâche créée. */
  readonly description: string;
  /** Bureau des tâches créées (celui de l'agent ; le bureau du CEO pour le CEO). */
  readonly officeId: Id;
  readonly assignee: RoutineAssignee;
  readonly schedule: RoutineSchedule;
  /** Fuseau IANA dans lequel se lisent les heures du planning (`Europe/Paris`). */
  readonly timeZone: string;
  /** Aucune échéance avant cet instant (création de la routine). */
  readonly startsAt: number;
  /** Dernière échéance possible (incluse) ; `null` : sans fin. */
  readonly endsAt: number | null;
  readonly missedPolicy: MissedPolicy;
  readonly status: RoutineStatus;
  /**
   * Prochaine échéance pas encore matérialisée ; `null` quand il n'y en a plus (exécution unique
   * faite, date de fin passée). Les échéances arrivées mais manquées pendant une pause sont
   * abandonnées à la reprise (voir `resumeRoutine`).
   */
  readonly nextDueAt: number | null;
}

/** Saisie d'une routine (création ou modification). */
export interface RoutineDraft {
  readonly title: string;
  readonly description: string;
  readonly officeId: Id;
  readonly assignee: RoutineAssignee;
  readonly schedule: RoutineSchedule;
  readonly timeZone: string;
  readonly endsAt?: number | null;
  readonly missedPolicy?: MissedPolicy;
}

/**
 * Une échéance sautée, gardée pour l'afficher comme dernier résultat : `computer_off` (politique
 * « ignorer », ordinateur éteint), `previous_running` (l'exécution précédente n'était pas finie),
 * `previous_paused` (elle est bloquée : son workflow est en pause), `previous_question` (son agent
 * attend une réponse de l'utilisateur, #327) ou `assignee_unavailable` (workflow supprimé ou devenu inutilisable, CEO absent, agent sans bureau).
 * `missedCount` : nombre d'échéances arrivées d'un coup (la dernière est `dueAt`).
 */
export type RoutineSkipReason =
  | "computer_off"
  | "previous_running"
  | "previous_paused"
  | "previous_question"
  | "assignee_unavailable";
export const ROUTINE_SKIP_REASONS: readonly RoutineSkipReason[] = [
  "computer_off",
  "previous_running",
  "previous_paused",
  "previous_question",
  "assignee_unavailable",
];
export interface RoutineSkip {
  readonly dueAt: number;
  readonly reason: RoutineSkipReason;
  readonly missedCount: number;
}

/**
 * Une échéance qui arrive dans cette tolérance après l'heure prévue est « à l'heure » : la répartition
 * s'exécute à chaque appel du navigateur, donc avec un léger retard. Au-delà, l'ordinateur était éteint.
 */
export const ON_TIME_TOLERANCE_MS = 5 * 60_000;

/**
 * Horizon des dates saisies (exécution unique, fin) : dix ans après maintenant. Au-delà, une date
 * n'a pas de sens pour une routine et des valeurs extrêmes (9e15) feraient échouer le calendrier ou
 * la base.
 */
export const MAX_HORIZON_MS = 10 * 366 * DAY_MS;

/** Plafond d'échéances renvoyées par un appel (aperçu, lot de matérialisation). */
export const MAX_OCCURRENCES_PER_CALL = 500;

const validateAssignee = (
  assignee: RoutineAssignee,
): Result<RoutineAssignee, OrganisationError> => {
  switch (assignee?.kind) {
    case "ceo":
      return ok({ kind: "ceo" });
    case "agent":
      return typeof assignee.agentId === "string" && assignee.agentId.trim() !== ""
        ? ok({ kind: "agent", agentId: assignee.agentId })
        : invalid("assignee", "Choisissez l'agent à qui confier la routine.");
    case "workflow":
      return typeof assignee.workflowId === "string" && assignee.workflowId.trim() !== ""
        ? ok({ kind: "workflow", workflowId: assignee.workflowId })
        : invalid("assignee", "Choisissez le workflow à lancer.");
    default:
      return invalid("assignee", "Destinataire de la routine inconnu.");
  }
};

/** Échéances strictement après `from` (au plus `n`), sans tenir compte de l'état actif ou en pause. */
export function nextOccurrences(
  routine: Pick<Routine, "schedule" | "timeZone" | "startsAt" | "endsAt">,
  from: number,
  n: number,
): number[] {
  return scheduleOccurrences(
    routine.schedule,
    routine.timeZone,
    Math.max(from, routine.startsAt - 1),
    Math.min(n, MAX_OCCURRENCES_PER_CALL),
    routine.endsAt,
  );
}

const firstAfter = (routine: Routine, instant: number): number | null =>
  nextOccurrences(routine, instant, 1)[0] ?? null;

/**
 * Échéances arrivées (de `nextDueAt` à `now` inclus), dans l'ordre, au plus
 * `MAX_OCCURRENCES_PER_CALL` ; rien pour une routine en pause ou terminée.
 */
export function dueOccurrences(routine: Routine, now: number): number[] {
  if (routine.status !== "active" || routine.nextDueAt === null || routine.nextDueAt > now) {
    return [];
  }
  return scheduleOccurrences(
    routine.schedule,
    routine.timeZone,
    routine.nextDueAt - 1,
    MAX_OCCURRENCES_PER_CALL,
    routine.endsAt === null ? now : Math.min(now, routine.endsAt),
  );
}

type Fields = Omit<Routine, keyof Timestamps | "id" | "nextDueAt" | "status">;

function validateFields(
  draft: RoutineDraft,
  startsAt: number,
  check: { future: boolean; now: number },
): Result<Fields, OrganisationError> {
  const text = validateTaskDraft({ title: draft.title, description: draft.description });
  if (!text.ok) return text;
  const timeZone = typeof draft.timeZone === "string" ? canonicalTimeZone(draft.timeZone) : null;
  if (timeZone === null) {
    return invalid("timeZone", "Fuseau horaire inconnu (attendu : un identifiant IANA).");
  }
  const schedule = validateSchedule(draft.schedule);
  if (!schedule.ok) return schedule;
  const horizon = check.now + MAX_HORIZON_MS;
  if (schedule.value.kind === "once" && schedule.value.at > horizon) {
    return invalid("schedule", "La date d'exécution est trop lointaine (dix ans au plus).");
  }
  if (check.future && schedule.value.kind === "once" && schedule.value.at <= check.now) {
    return invalid("schedule", "La date d'exécution doit être dans le futur.");
  }
  const assignee = validateAssignee(draft.assignee);
  if (!assignee.ok) return assignee;
  const endsAt = draft.endsAt ?? null;
  if (endsAt !== null && (!Number.isSafeInteger(endsAt) || endsAt <= startsAt)) {
    return invalid("endsAt", "La date de fin doit être postérieure au début de la routine.");
  }
  if (endsAt !== null && endsAt > horizon) {
    return invalid("endsAt", "La date de fin est trop lointaine (dix ans au plus).");
  }
  const missedPolicy = draft.missedPolicy ?? "run_once";
  if (!MISSED_POLICIES.includes(missedPolicy)) {
    return invalid("missedPolicy", "Politique en cas d'échéance manquée inconnue.");
  }
  return ok({
    title: text.value.title as string,
    description: text.value.description as string,
    officeId: draft.officeId,
    assignee: assignee.value,
    schedule: schedule.value,
    timeZone,
    startsAt,
    endsAt,
    missedPolicy,
  });
}

/** Refuse une routine qui ne s'exécuterait jamais (aucune échéance avant sa date de fin). */
function ensureSomeOccurrence(
  routine: Routine,
  nextDueAt: number | null,
): Result<number | null, OrganisationError> {
  if (nextDueAt !== null) return ok(nextDueAt);
  return routine.endsAt === null
    ? invalid("schedule", "Ce planning n'a aucune exécution à venir.")
    : invalid("endsAt", "Aucune exécution n'est prévue avant la date de fin.");
}

/** Crée une routine active : validation complète, prochaine échéance calculée depuis `now`. */
export function createRoutine(
  { id, now }: Creation,
  draft: RoutineDraft,
): Result<Routine, OrganisationError> {
  const fields = validateFields(draft, now, { future: true, now });
  if (!fields.ok) return fields;
  const routine: Routine = {
    ...fields.value,
    id,
    status: "active",
    nextDueAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const next = ensureSomeOccurrence(routine, firstAfter(routine, now));
  return next.ok ? ok({ ...routine, nextDueAt: next.value }) : next;
}

/**
 * Deux plannings identiques, champ par champ : l'ordre des clés d'un `jsonb` relu de la base n'est
 * pas celui du client, une comparaison de textes JSON y verrait une modification.
 */
function sameSchedule(a: RoutineSchedule, b: RoutineSchedule): boolean {
  switch (a.kind) {
    case "once":
      return b.kind === "once" && a.at === b.at;
    case "daily":
      return b.kind === "daily" && sameTime(a.time, b.time);
    case "weekly":
      return (
        b.kind === "weekly" &&
        sameTime(a.time, b.time) &&
        a.days.length === b.days.length &&
        a.days.every((day, index) => day === b.days[index])
      );
    case "monthly":
      return b.kind === "monthly" && a.dayOfMonth === b.dayOfMonth && sameTime(a.time, b.time);
    case "cron":
      return b.kind === "cron" && a.expression === b.expression;
  }
}

const sameTime = (a: { hour: number; minute: number }, b: { hour: number; minute: number }) =>
  a.hour === b.hour && a.minute === b.minute;

/**
 * Modification (champs partiels, ensemble revalidé). Changer le planning, le fuseau ou la fin
 * recalcule la prochaine échéance depuis `now` : rien n'est rattrapé.
 */
export function reviseRoutine(
  routine: Routine,
  changes: Partial<RoutineDraft>,
  now: number,
): Result<Routine, OrganisationError> {
  const draft: RoutineDraft = {
    title: changes.title ?? routine.title,
    description: changes.description ?? routine.description,
    officeId: changes.officeId ?? routine.officeId,
    assignee: changes.assignee ?? routine.assignee,
    schedule: changes.schedule ?? routine.schedule,
    timeZone: changes.timeZone ?? routine.timeZone,
    endsAt: changes.endsAt === undefined ? routine.endsAt : changes.endsAt,
    missedPolicy: changes.missedPolicy ?? routine.missedPolicy,
  };
  const retimed =
    changes.schedule !== undefined ||
    changes.timeZone !== undefined ||
    changes.endsAt !== undefined;
  const fields = validateFields(draft, routine.startsAt, { future: retimed, now });
  if (!fields.ok) return fields;
  const revised: Routine = { ...routine, ...fields.value, updatedAt: now };
  if (!retimed) return ok(revised);
  if (sameSchedule(revised.schedule, routine.schedule) && revised.timeZone === routine.timeZone) {
    if (revised.endsAt === routine.endsAt) return ok(revised);
  }
  const next = ensureSomeOccurrence(revised, firstAfter(revised, now));
  return next.ok ? ok({ ...revised, nextDueAt: next.value }) : next;
}

export const pauseRoutine = (routine: Routine, now: number): Routine => ({
  ...routine,
  status: "paused",
  updatedAt: now,
});

/** Reprise : la prochaine échéance est la première après `now` (les passages en pause sont perdus). */
export function resumeRoutine(routine: Routine, now: number): Routine {
  const resumed: Routine = { ...routine, status: "active", updatedAt: now };
  return { ...resumed, nextDueAt: firstAfter(resumed, now) };
}

/**
 * Où en est l'exécution précédente d'une routine : `finished` (voir `isRoutineRunFinished`),
 * `running` (pas finie, elle avance), `paused` (pas finie, son workflow attend une décision) ou
 * `question` (pas finie, son agent attend une réponse).
 */
export type PreviousRunState = "finished" | "running" | "paused" | "question";

const SKIP_REASON_OF: Record<Exclude<PreviousRunState, "finished">, RoutineSkipReason> = {
  running: "previous_running",
  paused: "previous_paused",
  question: "previous_question",
};

/** Ce que la matérialisation d'une routine décide à l'instant `now`. */
export interface MaterializationPlan {
  /** La routine avancée (`nextDueAt` après `now`) ; la même instance s'il n'y a rien à faire. */
  readonly routine: Routine;
  /** Une tâche à créer pour cette échéance (`caughtUp` : en retard ou après plusieurs échéances). */
  readonly run: { readonly dueAt: number; readonly caughtUp: boolean } | null;
  /** Une échéance à tracer comme sautée. */
  readonly skip: RoutineSkip | null;
}

/**
 * Décide quoi faire des échéances arrivées de la routine. Toutes les échéances arrivées sont
 * consommées d'un coup (la prochaine est la première après `now`) ; au plus UNE exécution en
 * résulte, pour la plus récente :
 *  - exécution précédente pas finie : rien n'est lancé, l'échéance est tracée `previous_running`
 *    (`previous_paused` si son workflow est en pause, `previous_question` si son agent attend une
 *    réponse : elle ne se terminera pas seule) ;
 *  - échéance manquée (en retard de plus de `ON_TIME_TOLERANCE_MS`) avec la politique `skip` : rien
 *    n'est lancé, tracée `computer_off` ;
 *  - sinon une exécution, marquée `caughtUp` si elle est en retard ou si plusieurs sont arrivées.
 * `previous` : état de l'exécution précédente (calculé par l'appelant sous le verrou).
 */
export function planMaterialization(
  routine: Routine,
  now: number,
  previous: PreviousRunState,
): MaterializationPlan {
  let count = 0;
  let last: number | null = null;
  for (let cursor = routine; ;) {
    const batch = dueOccurrences(cursor, now);
    if (batch.length === 0) break;
    count += batch.length;
    last = batch.at(-1) as number;
    if (batch.length < MAX_OCCURRENCES_PER_CALL) break;
    cursor = { ...cursor, nextDueAt: firstAfter(cursor, last) };
  }
  if (last === null) return { routine, run: null, skip: null };
  const advanced: Routine = { ...routine, nextDueAt: firstAfter(routine, Math.max(last, now)) };
  const late = now - last > ON_TIME_TOLERANCE_MS;
  if (previous !== "finished") {
    return {
      routine: advanced,
      run: null,
      skip: {
        dueAt: last,
        reason: SKIP_REASON_OF[previous],
        missedCount: count,
      },
    };
  }
  if (late && routine.missedPolicy === "skip") {
    return {
      routine: advanced,
      run: null,
      skip: { dueAt: last, reason: "computer_off", missedCount: count },
    };
  }
  return { routine: advanced, run: { dueAt: last, caughtUp: late || count > 1 }, skip: null };
}

/**
 * Une exécution est « finie » quand l'agent n'a plus rien à faire : « à valider » et « validée »
 * (la validation est humaine : attendre qu'elle ait lieu bloquerait une routine que personne ne
 * relit), ou échouée avec un motif qui demande une action (un échec ne doit pas bloquer la routine
 * à jamais). Backlog, à faire et en cours ne sont pas finies. Une pause de limite d'utilisation ou
 * un refus passager n'est pas un échec : la tâche reprendra seule.
 */
export const isRoutineRunFinished = (task: Pick<Task, "status" | "failure">): boolean =>
  task.status === "review" ||
  task.status === "done" ||
  (task.failure !== null && isBlockingFailure(task.failure));

/**
 * La tâche d'une exécution : titre et consigne de la routine, liée à elle par `link`. Avec un agent
 * (agent choisi, ou CEO) elle est « à faire » chez lui ; sans agent (workflow) elle est au backlog,
 * le lancement du workflow la prend en charge.
 */
export function routineTask(
  creation: Creation,
  routine: Pick<Routine, "title" | "description" | "officeId">,
  link: TaskRoutineLink,
  agent: Pick<Agent, "id" | "officeId"> | null,
): Result<Task, OrganisationError> {
  const created = createTask(
    creation,
    { title: routine.title, description: routine.description, officeId: routine.officeId },
    agent,
  );
  return created.ok ? ok({ ...created.value, routine: link }) : created;
}

/**
 * Une routine « bloquée » : son exécution en cours a un workflow en pause. Les échéances suivantes
 * sont sautées (`previous_paused`) tant que l'utilisateur ne l'a pas relancé ou arrêté.
 */
export interface RoutineBlocked {
  /** Titre de l'étape où le workflow s'est arrêté. */
  readonly stepName: string;
  readonly pauseMessage: string | null;
  readonly runId: Id;
  /** La tâche de l'exécution : « Relancer » et « Arrêter » la désignent. */
  readonly taskId: Id;
}

/** Dernier résultat d'une routine, tel que la liste l'affiche. */
export type RoutineLastResultKind =
  | "validated"
  | "to_validate"
  | "running"
  | "waiting_answer"
  | "paused"
  | "failed"
  | "skipped_computer_off"
  | "skipped_previous_running"
  | "skipped_previous_paused"
  | "skipped_previous_question"
  | "skipped_assignee_unavailable";

export interface RoutineLastResult {
  readonly kind: RoutineLastResultKind;
  readonly dueAt: number;
  /** Avancement du workflow (#234) ; absent pour un agent, le CEO ou une échéance sautée. */
  readonly workflowProgress?: WorkflowProgress;
}

/** Le plus récent (par échéance) entre la dernière tâche de la routine et la dernière échéance sautée. */
export function routineLastResult(
  lastTask: Pick<Task, "status" | "failure" | "routine" | "pendingQuestion" | "pausedAt"> | null,
  lastSkip: RoutineSkip | null,
): RoutineLastResult | null {
  const taskDue = lastTask?.routine?.dueAt ?? null;
  if (lastSkip && (taskDue === null || lastSkip.dueAt > taskDue)) {
    return { kind: `skipped_${lastSkip.reason}`, dueAt: lastSkip.dueAt };
  }
  if (!lastTask || taskDue === null) return null;
  if (lastTask.status === "done") return { kind: "validated", dueAt: taskDue };
  if (lastTask.status === "review") return { kind: "to_validate", dueAt: taskDue };
  if (lastTask.failure !== null && isBlockingFailure(lastTask.failure)) {
    return { kind: "failed", dueAt: taskDue };
  }
  if (isPaused(lastTask)) return { kind: "paused", dueAt: taskDue };
  return { kind: isAwaitingAnswer(lastTask) ? "waiting_answer" : "running", dueAt: taskDue };
}
