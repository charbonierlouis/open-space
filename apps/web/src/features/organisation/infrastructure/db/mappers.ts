import type { ActivityEntry, ActivityKind } from "../../domain/activity";
import type { Agent } from "../../domain/agent";
import { isAmbiance, type Ambiance } from "../../domain/ambiance";
import { readCeoDecisionSource } from "../../domain/ceo-decision";
import type { Company } from "../../domain/company";
import type { CustomProfile } from "../../domain/custom-profile";
import type { Office } from "../../domain/office";
import type { Task } from "../../domain/task";
import type {
  activityEntries,
  agents,
  companies,
  customProfiles,
  offices,
  tasks,
  workflowRuns,
  workflows,
} from "./schema";
import type { Workflow } from "../../domain/workflow";
import type { WorkflowRun, WorkflowRunStatus, StopReason } from "../../domain/workflow-run";

// Ligne ⇄ entité : les horodatages passent de `Date` (timestamptz) aux ms epoch du domaine.

/** Ligne sans `company_id` : le rattachement est l'affaire des dépôts, pas des entités du domaine. */
type Row<T extends { $inferSelect: unknown }> = Omit<T["$inferSelect"], "companyId">;

const ms = (date: Date): number => date.getTime();
const date = (instant: number): Date => new Date(instant);

/** Ambiance lue en base : la contrainte CHECK la garantit ; une autre valeur est un défaut de données. */
function toAmbiance(raw: string): Ambiance {
  if (!isAmbiance(raw)) throw new Error(`Ambiance inconnue en base : « ${raw} ».`);
  return raw;
}

/** Type lu en base : la contrainte CHECK le garantit ; une autre valeur est un défaut de données. */
function toKind<T extends string>(raw: string, allowed: readonly T[], what: string): T {
  const kind = allowed.find((candidate) => candidate === raw);
  if (kind === undefined) throw new Error(`Type de ${what} inconnu en base : « ${raw} ».`);
  return kind;
}

export const toOffice = (row: Row<typeof offices>): Office => ({
  id: row.id,
  kind: toKind(row.kind, ["standard", "ceo"], "bureau"),
  name: row.name,
  workingDirectory: row.workingDirectory,
  seats: row.seats,
  slot: { x: row.slotX, y: row.slotY },
  ambiance: toAmbiance(row.ambiance),
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromOffice = (office: Office): Row<typeof offices> => ({
  id: office.id,
  kind: office.kind,
  name: office.name,
  workingDirectory: office.workingDirectory,
  seats: office.seats,
  slotX: office.slot.x,
  slotY: office.slot.y,
  ambiance: office.ambiance,
  createdAt: date(office.createdAt),
  updatedAt: date(office.updatedAt),
});

export const toAgent = (row: Row<typeof agents>): Agent => ({
  id: row.id,
  kind: toKind(row.kind, ["hired", "ceo"], "agent"),
  name: row.name,
  role: row.role,
  systemPrompt: row.systemPrompt,
  allowedTools: row.allowedTools,
  toolApproval: row.toolApproval as Agent["toolApproval"],
  model: row.model,
  officeId: row.officeId,
  appearance: row.appearance,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromAgent = (agent: Agent): Row<typeof agents> => ({
  ...agent,
  allowedTools: [...agent.allowedTools],
  createdAt: date(agent.createdAt),
  updatedAt: date(agent.updatedAt),
});

/** Les deux colonnes de la tentative vont ensemble (CHECK) ; une ligne incohérente est un défaut de données. */
function toAttempt(row: Row<typeof tasks>): Task["attempt"] {
  if (row.attemptId === null && row.attemptClaimedAt === null) return null;
  if (row.attemptId === null || row.attemptClaimedAt === null) {
    throw new Error(`Tentative incohérente en base pour la tâche ${row.id}.`);
  }
  return { id: row.attemptId, claimedAt: ms(row.attemptClaimedAt) };
}

export const toTask = (row: Row<typeof tasks>): Task => ({
  id: row.id,
  title: row.title,
  description: row.description,
  status: row.status as Task["status"],
  officeId: row.officeId,
  agentId: row.agentId,
  result: row.result,
  resultTruncated: row.resultTruncated,
  failure: row.failure,
  usage: row.usage,
  attempt: toAttempt(row),
  feedback: row.feedback,
  reviewedResult: row.reviewedResult,
  reviewedResultTruncated: row.reviewedResultTruncated,
  ceoDecision: row.ceoDecision
    ? { ...row.ceoDecision, source: readCeoDecisionSource(row.ceoDecision) }
    : null,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromTask = ({ attempt, ...task }: Task): Row<typeof tasks> => ({
  ...task,
  attemptId: attempt?.id ?? null,
  attemptClaimedAt: attempt === null ? null : date(attempt.claimedAt),
  createdAt: date(task.createdAt),
  updatedAt: date(task.updatedAt),
});

export const toActivityEntry = (row: Row<typeof activityEntries>): ActivityEntry => ({
  id: row.id,
  at: ms(row.at),
  kind: row.kind as ActivityKind,
  officeId: row.officeId,
  agentId: row.agentId,
  taskId: row.taskId,
  message: row.message,
});

export const fromActivityEntry = (entry: ActivityEntry): Row<typeof activityEntries> => ({
  ...entry,
  at: date(entry.at),
});

export const toCustomProfile = (row: Row<typeof customProfiles>): CustomProfile => ({
  id: row.id,
  name: row.name,
  jobTitle: row.jobTitle,
  instructions: row.instructions,
  capabilities: row.capabilities as CustomProfile["capabilities"],
  speed: row.speed as CustomProfile["speed"],
  color: row.color,
  createdAt: ms(row.createdAt),
});

export const fromCustomProfile = (profile: CustomProfile): Row<typeof customProfiles> => ({
  ...profile,
  capabilities: [...profile.capabilities],
  createdAt: date(profile.createdAt),
});

export const toWorkflow = (row: Row<typeof workflows>): Workflow => ({
  id: row.id,
  origin: "custom",
  name: row.name,
  description: row.description,
  startStepId: row.startStepId,
  maxLoops: row.maxLoops,
  steps: row.steps,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

/** Seuls les workflows personnels sont stockés : `origin` n'a pas de colonne. */
export const fromWorkflow = (workflow: Workflow): Row<typeof workflows> => ({
  id: workflow.id,
  name: workflow.name,
  description: workflow.description,
  startStepId: workflow.startStepId,
  maxLoops: workflow.maxLoops,
  steps: structuredClone(workflow.steps) as Row<typeof workflows>["steps"],
  createdAt: date(workflow.createdAt),
  updatedAt: date(workflow.updatedAt),
});

const RUN_STATUSES: readonly WorkflowRunStatus[] = ["running", "paused", "completed", "stopped"];
const STOP_REASONS: readonly StopReason[] = ["too_many_loops", "user"];

export const toWorkflowRun = (row: Row<typeof workflowRuns>): WorkflowRun => ({
  id: row.id,
  taskId: row.taskId,
  workflowId: row.workflowId,
  steps: row.steps,
  maxLoops: row.maxLoops,
  assignments: row.assignments,
  currentStepId: row.currentStepId,
  currentAttemptId: row.currentAttemptId,
  loops: row.loops,
  status: toKind(row.status, RUN_STATUSES, "exécution de workflow"),
  stopReason:
    row.stopReason === null ? null : toKind(row.stopReason, STOP_REASONS, "motif d'arrêt"),
  pauseMessage: row.pauseMessage,
  pendingKoComment: row.pendingKoComment,
  lastWork: row.lastWork,
  history: row.history,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromWorkflowRun = (run: WorkflowRun): Row<typeof workflowRuns> => ({
  id: run.id,
  taskId: run.taskId,
  workflowId: run.workflowId,
  steps: structuredClone(run.steps) as Row<typeof workflowRuns>["steps"],
  maxLoops: run.maxLoops,
  assignments: { ...run.assignments },
  currentStepId: run.currentStepId,
  currentAttemptId: run.currentAttemptId,
  loops: run.loops,
  status: run.status,
  stopReason: run.stopReason,
  pauseMessage: run.pauseMessage,
  pendingKoComment: run.pendingKoComment,
  lastWork: run.lastWork === null ? null : { ...run.lastWork },
  history: structuredClone(run.history) as Row<typeof workflowRuns>["history"],
  createdAt: date(run.createdAt),
  updatedAt: date(run.updatedAt),
});

export const toCompany = (row: Row<typeof companies> & { companyId?: never }): Company => ({
  id: row.id,
  name: row.name,
  ownerUserId: row.ownerUserId,
  claimedLegacy: row.claimedLegacy,
  ceoAutoAssign: row.ceoAutoAssign,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromCompany = (company: Company): Row<typeof companies> => ({
  ...company,
  createdAt: date(company.createdAt),
  updatedAt: date(company.updatedAt),
});
