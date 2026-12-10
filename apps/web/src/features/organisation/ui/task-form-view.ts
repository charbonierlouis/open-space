import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { hasProject, type Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_FEEDBACK_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  validateTaskDraft,
  type TaskView,
} from "../domain/task";
import { clockLabel } from "./task-board-view";
import type { ScheduleChoice } from "./routine-form-view";

export const TASK_TITLE_MAX = MAX_TASK_TITLE_LENGTH;
export const TASK_DESCRIPTION_MAX = MAX_TASK_DESCRIPTION_LENGTH;
export const TASK_FEEDBACK_MAX = MAX_TASK_FEEDBACK_LENGTH;

export interface TaskFormValues {
  readonly title: string;
  readonly description: string;
  readonly officeId: Id;
}

export interface TaskFormErrors {
  title?: string;
  description?: string;
  officeId?: string;
}

/** Validation du formulaire « Nouvelle tâche » : les règles du domaine, messages compris. */
export function checkTaskForm(values: TaskFormValues): Result<TaskFormValues, TaskFormErrors> {
  const errors: TaskFormErrors = {};
  const title = validateTaskDraft({ title: values.title });
  if (!title.ok) errors.title = title.error.message;
  const description = validateTaskDraft({ description: values.description });
  if (!description.ok) errors.description = description.error.message;
  if (values.officeId === "") errors.officeId = "Choisissez un bureau.";
  if (!title.ok || !description.ok || Object.keys(errors).length > 0) return err(errors);
  return ok({ ...values, ...title.value });
}

/** Bureau proposé à la création : celui du filtre du tableau, sinon le bureau ciblé, sinon le premier bureau standard. */
export function defaultOfficeId(
  offices: readonly Pick<Office, "id" | "kind">[],
  filter: Id | null,
  focused: Id | null,
): Id {
  const known = (id: Id | null): id is Id => id !== null && offices.some((o) => o.id === id);
  if (known(filter)) return filter;
  if (known(focused)) return focused;
  // Le bureau du CEO n'exécute aucune tâche (avant #88) : on propose d'abord un bureau standard.
  return (offices.find((o) => o.kind === "standard") ?? offices[0])?.id ?? "";
}

/** Compteur du commentaire (« 12 / 2000 ») ; `over` : au-delà de la limite du domaine. */
export function feedbackCount(text: string): { text: string; over: boolean } {
  const length = text.trim().length;
  return { text: `${length} / ${TASK_FEEDBACK_MAX}`, over: length > TASK_FEEDBACK_MAX };
}

function durationLabel(durationMs: number): string {
  const minutes = Math.floor(durationMs / 60_000);
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

export interface TaskResultView {
  readonly title: string;
  /** « Rose a terminé à 11 h 05 · 12 min de travail ». */
  readonly byline: string;
  readonly agentName: string | null;
  /** « Ce que Rose a fait ». */
  readonly resultHeading: string;
  /** Le résultat, en texte brut : jamais interprété comme HTML ou Markdown. */
  readonly text: string;
  readonly truncatedNote: string | null;
  /** « Un commentaire pour Rose (si vous redemandez) ». */
  readonly commentLabel: string;
}

/** Contenu de la fenêtre « Voir le résultat » d'une tâche à valider. */
export function taskResultView(
  task: Pick<TaskView, "title" | "result" | "resultTruncated" | "updatedAt" | "usage">,
  agent: Pick<Agent, "name"> | null,
): TaskResultView {
  const who = agent?.name ?? "l'agent";
  const finished = `à ${clockLabel(task.updatedAt)}`;
  const work = task.usage ? ` · ${durationLabel(task.usage.durationMs)} de travail` : "";
  return {
    title: task.title,
    byline: agent ? `${agent.name} a terminé ${finished}${work}` : `Terminé ${finished}${work}`,
    agentName: agent?.name ?? null,
    resultHeading: `Ce que ${who} a fait`,
    text: task.result?.trim() ? task.result : "L'agent n'a pas laissé de compte rendu.",
    truncatedNote: task.resultTruncated
      ? "Le résultat était trop long : la fin a été coupée."
      : null,
    commentLabel: `Un commentaire pour ${who} (si vous redemandez)`,
  };
}

/** Avertissement affiché tant qu'un commentaire est saisi : « Valider » ne l'enverrait pas. */
export const APPROVE_WITH_COMMENT_HINT =
  "Votre commentaire ne sera pas envoyé si vous validez : utilisez « Redemander », ou effacez-le pour valider.";

/**
 * État des boutons de la fenêtre du résultat. Un commentaire n'est transmis qu'avec « Redemander » :
 * « Valider » est donc désactivé tant qu'un commentaire est saisi (il serait perdu en silence), et un
 * texte l'explique.
 */
export function reviewDecision(feedback: string): {
  count: { text: string; over: boolean };
  approveDisabled: boolean;
  approveHint: string | null;
} {
  const typed = feedback.trim() !== "";
  return {
    count: feedbackCount(feedback),
    approveDisabled: typed,
    approveHint: typed ? APPROVE_WITH_COMMENT_HINT : null,
  };
}

/** Avertissement du formulaire de tâche (#138) : un bureau standard sans projet n'exécute rien tant que son projet n'est pas choisi. */
export function officeProjectNotice(
  office: Pick<Office, "kind" | "workingDirectory"> | undefined,
): string | null {
  return office && office.kind === "standard" && !hasProject(office)
    ? "Ce bureau n'a pas encore de projet : ses tâches attendront qu'il soit choisi."
    : null;
}

/** « Quand ? » (#122) : tout de suite, à une date (routine à exécution unique) ou régulièrement. */
export type WhenChoice = "asap" | "date" | "recurring";

export const WHEN_CHOICES: readonly { value: WhenChoice; label: string }[] = [
  { value: "asap", label: "Dès que possible" },
  { value: "date", label: "À une date" },
  { value: "recurring", label: "↻ Régulièrement" },
];

/**
 * Ce que le formulaire propose selon « Quand ? » : une tâche programmée naît à l'heure prévue, elle
 * ne peut donc pas être mise au Backlog ; il faut dire à qui la confier.
 */
export function whenActions(when: WhenChoice): { backlog: boolean; scheduled: boolean } {
  return { backlog: when === "asap", scheduled: when !== "asap" };
}

/** Le planning que « Quand ? » impose : une date = exécution unique, régulièrement = jamais « Une fois ». */
export function scheduleKindFor(when: WhenChoice, current: ScheduleChoice): ScheduleChoice {
  if (when === "date") return "once";
  if (when === "recurring") return current === "once" ? "weekly" : current;
  return current;
}

/** « « Rapport » est programmée : chaque lundi à 8:00. » */
export function scheduledMessage(title: string, summary: string): string {
  return `« ${title} » est programmée : ${summary.charAt(0).toLowerCase()}${summary.slice(1)}.`;
}
