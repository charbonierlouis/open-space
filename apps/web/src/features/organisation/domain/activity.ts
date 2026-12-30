import type { Id } from "@open-space/shared/domain";

export const MAX_ACTIVITY_MESSAGE_LENGTH = 500;

export type ActivityKind =
  | "office.opened"
  | "office.closed"
  | "agent.hired"
  | "agent.moved"
  | "agent.dismissed"
  | "task.created"
  | "task.assigned"
  | "task.unassigned"
  | "task.delegated"
  | "task.started"
  | "task.completed"
  | "task.failed"
  | "task.rejected"
  | "task.reset"
  | "task.lost"
  | "task.retried"
  | "task.question"
  | "task.answered"
  | "task.paused"
  | "task.resumed"
  | "task.approved"
  | "task.reworked"
  | "task.deleted"
  | "workflow.created"
  | "workflow.started"
  | "workflow.paused"
  | "workflow.resumed"
  | "workflow.completed"
  | "workflow.stopped";

/** Entrée du journal (append-only) : texte brut, jamais interprété. */
export interface ActivityEntry {
  readonly id: Id;
  readonly at: number;
  readonly kind: ActivityKind;
  readonly officeId: Id | null;
  readonly agentId: Id | null;
  readonly taskId: Id | null;
  readonly message: string;
}

/** Entrée décrite par le domaine ; l'identifiant est attribué à l'enregistrement. */
export type ActivityDraft = Omit<ActivityEntry, "id">;

const LABELS: Record<ActivityKind, string> = {
  "office.opened": "Bureau ouvert",
  "office.closed": "Bureau fermé",
  "agent.hired": "Agent recruté",
  "agent.moved": "Agent déplacé",
  "agent.dismissed": "Agent congédié",
  "task.created": "Tâche créée",
  "task.assigned": "Tâche affectée",
  "task.unassigned": "Tâche désaffectée",
  "task.delegated": "Tâche confiée par le CEO",
  "task.started": "Tâche démarrée",
  "task.completed": "Tâche terminée",
  "task.failed": "Tâche en échec",
  "task.rejected": "Tâche refusée",
  "task.reset": "Tâche remise à faire",
  "task.lost": "Session perdue",
  "task.retried": "Tâche relancée",
  "task.question": "Question posée",
  "task.answered": "Réponse envoyée",
  "task.paused": "Tâche mise en pause",
  "task.resumed": "Tâche reprise",
  "task.approved": "Tâche approuvée",
  "task.reworked": "Tâche à reprendre",
  "task.deleted": "Tâche supprimée",
  "workflow.created": "Workflow créé",
  "workflow.started": "Workflow lancé",
  "workflow.paused": "Workflow en pause",
  "workflow.resumed": "Workflow relancé",
  "workflow.completed": "Workflow terminé",
  "workflow.stopped": "Workflow arrêté",
};

/**
 * Coupe à `MAX_ACTIVITY_MESSAGE_LENGTH` unités UTF-16, l'ellipse « … » comprise, sans jamais
 * couper une paire de substitution (un emoji) en deux : la coupe recule d'une unité si elle
 * tombe après une moitié haute.
 */
export function truncateActivityMessage(text: string): string {
  if (text.length <= MAX_ACTIVITY_MESSAGE_LENGTH) return text;
  let end = MAX_ACTIVITY_MESSAGE_LENGTH - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end)}…`;
}

function draft(
  kind: ActivityKind,
  at: number,
  refs: { officeId: Id | null; agentId: Id | null; taskId: Id | null },
  subject: string,
  detail?: string,
): ActivityDraft {
  const suffix = detail === undefined ? "" : ` (${detail})`;
  return {
    at,
    kind,
    ...refs,
    message: truncateActivityMessage(`${LABELS[kind]} : ${subject}${suffix}`),
  };
}

export const officeActivity = (
  kind: ActivityKind,
  office: { readonly id: Id; readonly name: string },
  at: number,
): ActivityDraft =>
  draft(kind, at, { officeId: office.id, agentId: null, taskId: null }, office.name);

export const agentActivity = (
  kind: ActivityKind,
  agent: { readonly id: Id; readonly name: string; readonly officeId: Id | null },
  at: number,
  detail?: string,
): ActivityDraft =>
  draft(
    kind,
    at,
    { officeId: agent.officeId, agentId: agent.id, taskId: null },
    agent.name,
    detail,
  );

export const taskActivity = (
  kind: ActivityKind,
  task: {
    readonly id: Id;
    readonly title: string;
    readonly officeId: Id;
    readonly agentId: Id | null;
  },
  at: number,
  detail?: string,
): ActivityDraft =>
  draft(
    kind,
    at,
    { officeId: task.officeId, agentId: task.agentId, taskId: task.id },
    task.title,
    detail,
  );

/** Tâche confiée à un groupe d'agents (#415) : elle n'a pas encore d'agent. */
export const taskAssignedToGroupActivity = (
  task: { readonly id: Id; readonly title: string; readonly officeId: Id },
  group: { readonly name: string },
  at: number,
): ActivityDraft =>
  taskActivity("task.assigned", { ...task, agentId: null }, at, `groupe « ${group.name} »`);

/**
 * Création d'une tâche par un agent pendant sa tâche source (#212) : l'entrée est attribuée à
 * l'agent qui l'a créée (`agentId`), pas à l'agent cible.
 */
export const agentCreatedTaskActivity = (
  task: { readonly id: Id; readonly title: string; readonly officeId: Id },
  creator: { readonly id: Id; readonly name: string },
  source: { readonly title: string },
  at: number,
): ActivityDraft =>
  draft(
    "task.created",
    at,
    { officeId: task.officeId, agentId: creator.id, taskId: task.id },
    task.title,
    `par ${creator.name}, depuis « ${source.title} »`,
  );

/**
 * Création d'un workflow par un agent pendant sa tâche source (#213) : l'entrée est attribuée à
 * l'agent créateur et rattachée à la tâche source.
 */
export const agentCreatedWorkflowActivity = (
  workflow: { readonly name: string },
  creator: { readonly id: Id; readonly name: string },
  source: { readonly id: Id; readonly title: string; readonly officeId: Id },
  at: number,
): ActivityDraft =>
  draft(
    "workflow.created",
    at,
    { officeId: source.officeId, agentId: creator.id, taskId: source.id },
    workflow.name,
    `par ${creator.name}, depuis « ${source.title} »`,
  );

/**
 * Lancement d'un workflow par un agent (#213) : rattaché à la tâche lancée, attribué à l'agent qui
 * l'a demandé (pas à l'agent de la première étape).
 */
export const agentStartedWorkflowActivity = (
  task: { readonly id: Id; readonly title: string; readonly officeId: Id },
  workflow: { readonly name: string },
  launcher: { readonly id: Id; readonly name: string },
  at: number,
): ActivityDraft =>
  draft(
    "workflow.started",
    at,
    { officeId: task.officeId, agentId: launcher.id, taskId: task.id },
    task.title,
    `« ${workflow.name} », lancé par ${launcher.name}`,
  );

export const toActivityEntry = (id: Id, entry: ActivityDraft): ActivityEntry => ({ id, ...entry });
