import type { AgentConversation, AgentMessage } from "../../domain/agent-conversation";
import type { ActivityEntry, ActivityKind } from "../../domain/activity";
import {
  DELIVERABLE_KINDS,
  DELIVERABLE_ORIGINS,
  isSkillLevel,
  isSkillName,
  type SkillLevel,
  type SkillLevels,
} from "@open-space/shared/domain";
import type { TaskDeliverable } from "../../domain/deliverable";
import type { Agent } from "../../domain/agent";
import { DEFAULT_AMBIANCE, isAmbiance, type Ambiance } from "../../domain/ambiance";
import { readCeoDecisionSource } from "../../domain/ceo-decision";
import type { Company } from "../../domain/company";
import type { Conversation, ConversationMessage } from "../../domain/conversation";
import type { CustomProfile } from "../../domain/custom-profile";
import type { Office } from "../../domain/office";
import type { OfficeGuideline } from "../../domain/office-guideline";
import {
  MISSED_POLICIES,
  ROUTINE_SKIP_REASONS,
  type Routine,
  type RoutineAssignee,
  type RoutineSkip,
  type RoutineStatus,
} from "../../domain/routine";
import { normalizeGroupName, type AgentGroup } from "../../domain/agent-group";
import type { Task } from "../../domain/task";
import { TOOL_KINDS, type ToolRef } from "../../domain/tool";
import type { ToolAccess } from "../../domain/tool-access";
import type {
  activityEntries,
  agentGroups,
  agents,
  companies,
  companyTools,
  agentConversationMessages,
  agentConversations,
  conversationMessages,
  conversations,
  customProfiles,
  deliverables,
  offices,
  routines,
  routineSkips,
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

/**
 * Ambiance lue en base. Une valeur inconnue vient d'une version plus récente (retour arrière, #439) :
 * le bureau s'affiche avec l'ambiance par défaut, sans faire échouer la lecture.
 */
function toAmbiance(raw: string, officeId: string): Ambiance {
  if (isAmbiance(raw)) return raw;
  console.error(
    `[organisation] ambiance inconnue en base : ${JSON.stringify(raw)} (bureau ${officeId}), affichée avec l'ambiance par défaut.`,
  );
  return DEFAULT_AMBIANCE;
}

/** Type d'outil de l'ancien modèle (#290) : ses lignes restent en base, ignorées. */
const LEGACY_CONNECTOR_KIND = "connector";

/** Type lu en base : la contrainte CHECK le garantit ; une autre valeur est un défaut de données. */
function toKind<T extends string>(raw: string, allowed: readonly T[], what: string): T {
  const kind = allowed.find((candidate) => candidate === raw);
  if (kind === undefined) throw new Error(`Type de ${what} inconnu en base : « ${raw} ».`);
  return kind;
}

/** Accès lu en base (jsonb) : une autre forme est un défaut de données, jamais un accès « par défaut ». */
function toToolAccess(raw: unknown): ToolAccess {
  const value = raw as { mode?: unknown; toolIds?: unknown } | null;
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (value.mode === "inherit" && keys.length === 1) return { mode: "inherit" };
    if (
      value.mode === "explicit" &&
      keys.length === 2 &&
      Array.isArray(value.toolIds) &&
      value.toolIds.every((id): id is string => typeof id === "string")
    ) {
      return { mode: "explicit", toolIds: [...value.toolIds] };
    }
  }
  throw new Error(`Accès aux outils illisible en base : ${JSON.stringify(raw)}.`);
}

/** Copie d'écriture : la ligne ne partage pas la liste d'identifiants de l'entité. */
const fromToolAccess = (access: ToolAccess): ToolAccess =>
  access.mode === "inherit"
    ? { mode: "inherit" }
    : { mode: "explicit", toolIds: [...access.toolIds] };

/** Consignes lues en base (jsonb) : une autre forme est un défaut de données, jamais une liste vide. */
function toGuidelines(raw: unknown): OfficeGuideline[] {
  const guidelines = Array.isArray(raw) ? raw.map(toGuideline) : [null];
  if (guidelines.every((guideline) => guideline !== null)) return guidelines;
  throw new Error(`Consignes de bureau illisibles en base : ${JSON.stringify(raw)}.`);
}

function toGuideline(raw: unknown): OfficeGuideline | null {
  if (typeof raw !== "object" || raw === null || Object.keys(raw).length !== 2) return null;
  const { id, text } = raw as Partial<Record<"id" | "text", unknown>>;
  return typeof id === "string" && typeof text === "string" ? { id, text } : null;
}

export const toOffice = (row: Row<typeof offices>): Office => ({
  id: row.id,
  kind: toKind(row.kind, ["standard", "ceo"], "bureau"),
  name: row.name,
  workingDirectory: row.workingDirectory,
  seats: row.seats,
  slot: { x: row.slotX, y: row.slotY },
  ambiance: toAmbiance(row.ambiance, row.id),
  toolAccess: toToolAccess(row.toolAccess),
  guidelines: toGuidelines(row.guidelines),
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
  toolAccess: fromToolAccess(office.toolAccess),
  guidelines: office.guidelines.map(({ id, text }) => ({ id, text })),
  createdAt: date(office.createdAt),
  updatedAt: date(office.updatedAt),
});

export const toAgentGroup = (
  row: Row<typeof agentGroups>,
  memberIds: readonly string[],
): AgentGroup => ({
  id: row.id,
  officeId: row.officeId,
  name: row.name,
  memberIds,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

/** Sans les membres, qui ont leur table. */
export const fromAgentGroup = (group: AgentGroup): Row<typeof agentGroups> => ({
  id: group.id,
  officeId: group.officeId,
  name: group.name,
  normalizedName: normalizeGroupName(group.name),
  createdAt: date(group.createdAt),
  updatedAt: date(group.updatedAt),
});

/**
 * Niveaux par skill lus en base (#209) : NULL ou forme inattendue = absents ; un nom invalide ou une
 * valeur inconnue est ignoré (le défaut s'applique) plutôt que de faire échouer la lecture.
 */
function skillLevelsOf(raw: unknown): { skillLevels?: SkillLevels } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const levels: Record<string, SkillLevel> = {};
  for (const [name, level] of Object.entries(raw)) {
    if (isSkillName(name) && isSkillLevel(level)) levels[name] = level;
  }
  return Object.keys(levels).length > 0 ? { skillLevels: levels } : {};
}

export const toAgent = (row: Row<typeof agents>): Agent => ({
  id: row.id,
  kind: toKind(row.kind, ["hired", "ceo"], "agent"),
  name: row.name,
  role: row.role,
  systemPrompt: row.systemPrompt,
  allowedTools: row.allowedTools,
  // NULL en base : agent d'avant #69, la clé reste absente (ancien comportement).
  ...(row.requestableTools !== null && { requestableTools: row.requestableTools }),
  ...skillLevelsOf(row.skillLevels),
  toolApproval: row.toolApproval as Agent["toolApproval"],
  model: row.model,
  officeId: row.officeId,
  profileId: row.profileId,
  appearance: row.appearance,
  toolAccess: toToolAccess(row.toolAccess),
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

const skillLevelsToRecord = (levels: SkillLevels): Record<string, string> =>
  Object.fromEntries(
    Object.entries(levels).filter((entry): entry is [string, SkillLevel] => entry[1] !== undefined),
  );

/**
 * Ligne d'écriture d'un agent. La colonne `connector_levels` (ancien modèle, #290) n'est JAMAIS écrite :
 * absente de la ligne, elle reste intacte en base (pas de migration).
 */
export const fromAgent = (agent: Agent): Omit<Row<typeof agents>, "connectorLevels"> => ({
  ...agent,
  allowedTools: [...agent.allowedTools],
  requestableTools: agent.requestableTools === undefined ? null : [...agent.requestableTools],
  skillLevels: agent.skillLevels === undefined ? null : skillLevelsToRecord(agent.skillLevels),
  toolAccess: fromToolAccess(agent.toolAccess),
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

/** Routine, échéance et mode manuel vont ensemble (CHECK) ; une ligne incohérente est un défaut de données. */
function toRoutineLink(row: Row<typeof tasks>): Task["routine"] {
  if (row.routineId === null && row.routineDueAt === null) return null;
  if (row.routineId === null || row.routineDueAt === null) {
    throw new Error(`Lien de routine incohérent en base pour la tâche ${row.id}.`);
  }
  return { routineId: row.routineId, dueAt: ms(row.routineDueAt), manual: row.routineManual };
}

/** Les quatre colonnes de la trace vont ensemble (CHECK) ; une ligne incohérente est un défaut de données. */
function toCreatedByAgent(row: Row<typeof tasks>): Task["createdByAgent"] {
  const { createdByAgentId, createdByAgentSourceTaskId, createdByAgentDepth } = row;
  const requestId = row.createdByAgentRequestId;
  if (
    createdByAgentId === null &&
    createdByAgentSourceTaskId === null &&
    createdByAgentDepth === null &&
    requestId === null
  ) {
    return null;
  }
  if (
    createdByAgentId === null ||
    createdByAgentSourceTaskId === null ||
    createdByAgentDepth === null ||
    requestId === null
  ) {
    throw new Error(`Trace de tâche créée par un agent incohérente en base pour ${row.id}.`);
  }
  return {
    agentId: createdByAgentId,
    sourceTaskId: createdByAgentSourceTaskId,
    depth: createdByAgentDepth,
    requestId,
  };
}

/**
 * Une tâche terminée sans date de fin (validée par l'ancien code pendant le déploiement de la
 * migration 0033) prend sa dernière modification, comme les tâches déjà terminées à ce moment-là.
 */
const toCompletedAt = (row: Row<typeof tasks>): number | null => {
  const end = row.completedAt ?? (row.status === "done" ? row.updatedAt : null);
  return end === null ? null : ms(end);
};

export const toTask = (row: Row<typeof tasks>): Task => ({
  id: row.id,
  title: row.title,
  description: row.description,
  status: row.status as Task["status"],
  officeId: row.officeId,
  agentId: row.agentId,
  groupId: row.groupId,
  result: row.result,
  resultTruncated: row.resultTruncated,
  failure: row.failure,
  usage: row.usage,
  attempt: toAttempt(row),
  pausedAt: row.pausedAt === null ? null : ms(row.pausedAt),
  feedback: row.feedback,
  reviewedResult: row.reviewedResult,
  reviewedResultTruncated: row.reviewedResultTruncated,
  pendingQuestion: row.pendingQuestion,
  exchanges: row.exchanges,
  ceoDecision: row.ceoDecision
    ? { ...row.ceoDecision, source: readCeoDecisionSource(row.ceoDecision) }
    : null,
  routine: toRoutineLink(row),
  createdByAgent: toCreatedByAgent(row),
  completedAt: toCompletedAt(row),
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromTask = ({
  attempt,
  routine,
  createdByAgent,
  ...task
}: Task): Row<typeof tasks> => ({
  ...task,
  exchanges: [...task.exchanges],
  createdByAgentId: createdByAgent?.agentId ?? null,
  createdByAgentSourceTaskId: createdByAgent?.sourceTaskId ?? null,
  createdByAgentDepth: createdByAgent?.depth ?? null,
  createdByAgentRequestId: createdByAgent?.requestId ?? null,
  routineId: routine?.routineId ?? null,
  routineDueAt: routine === null ? null : date(routine.dueAt),
  routineManual: routine?.manual ?? false,
  attemptId: attempt?.id ?? null,
  attemptClaimedAt: attempt === null ? null : date(attempt.claimedAt),
  pausedAt: task.pausedAt === null ? null : date(task.pausedAt),
  completedAt: task.completedAt === null ? null : date(task.completedAt),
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

export const toDeliverable = (row: Row<typeof deliverables>): TaskDeliverable => ({
  id: row.id,
  taskId: row.taskId,
  agentId: row.agentId,
  officeId: row.officeId,
  workingDirectory: row.workingDirectory,
  path: row.path,
  kind: toKind(row.kind, DELIVERABLE_KINDS, "livrable"),
  title: row.title,
  bytes: row.bytes,
  origin: toKind(row.origin, DELIVERABLE_ORIGINS, "origine de livrable"),
  createdAt: ms(row.createdAt),
});

export const fromDeliverable = (deliverable: TaskDeliverable): Row<typeof deliverables> => ({
  ...deliverable,
  createdAt: date(deliverable.createdAt),
});

export const toCustomProfile = (row: Row<typeof customProfiles>): CustomProfile => ({
  id: row.id,
  name: row.name,
  jobTitle: row.jobTitle,
  instructions: row.instructions,
  capabilities: row.capabilities as CustomProfile["capabilities"],
  model: row.model as CustomProfile["model"],
  color: row.color,
  createdAt: ms(row.createdAt),
});

export const fromCustomProfile = (profile: CustomProfile): Row<typeof customProfiles> => ({
  ...profile,
  capabilities: [...profile.capabilities],
  createdAt: date(profile.createdAt),
});

/** Les trois colonnes de la trace vont ensemble (CHECK) ; une ligne incohérente est un défaut de données. */
function toWorkflowCreatedByAgent(row: Row<typeof workflows>): Workflow["createdByAgent"] {
  const agentId = row.createdByAgentId;
  const sourceTaskId = row.createdByAgentSourceTaskId;
  const requestId = row.createdByAgentRequestId;
  if (agentId === null && sourceTaskId === null && requestId === null) return null;
  if (agentId === null || sourceTaskId === null || requestId === null) {
    throw new Error(`Trace de workflow créé par un agent incohérente en base pour ${row.id}.`);
  }
  return { agentId, sourceTaskId, requestId };
}

/** Idem pour l'exécution lancée par un agent. */
function toRunStartedByAgent(row: Row<typeof workflowRuns>): WorkflowRun["startedByAgent"] {
  const agentId = row.startedByAgentId;
  const sourceTaskId = row.startedByAgentSourceTaskId;
  const requestId = row.startedByAgentRequestId;
  if (agentId === null && sourceTaskId === null && requestId === null) return null;
  if (agentId === null || sourceTaskId === null || requestId === null) {
    throw new Error(`Trace d'exécution lancée par un agent incohérente en base pour ${row.id}.`);
  }
  return { agentId, sourceTaskId, requestId };
}

export const toWorkflow = (row: Row<typeof workflows>): Workflow => ({
  id: row.id,
  origin: "custom",
  name: row.name,
  description: row.description,
  startStepId: row.startStepId,
  maxLoops: row.maxLoops,
  steps: row.steps,
  createdByAgent: toWorkflowCreatedByAgent(row),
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
  createdByAgentId: workflow.createdByAgent?.agentId ?? null,
  createdByAgentSourceTaskId: workflow.createdByAgent?.sourceTaskId ?? null,
  createdByAgentRequestId: workflow.createdByAgent?.requestId ?? null,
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
  startedByAgent: toRunStartedByAgent(row),
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromWorkflowRun = (run: WorkflowRun): Row<typeof workflowRuns> => ({
  id: run.id,
  taskId: run.taskId,
  workflowId: run.workflowId,
  steps: structuredClone(run.steps) as Row<typeof workflowRuns>["steps"],
  maxLoops: run.maxLoops,
  currentStepId: run.currentStepId,
  currentAttemptId: run.currentAttemptId,
  loops: run.loops,
  status: run.status,
  stopReason: run.stopReason,
  pauseMessage: run.pauseMessage,
  pendingKoComment: run.pendingKoComment,
  lastWork: run.lastWork === null ? null : { ...run.lastWork },
  history: structuredClone(run.history) as Row<typeof workflowRuns>["history"],
  startedByAgentId: run.startedByAgent?.agentId ?? null,
  startedByAgentSourceTaskId: run.startedByAgent?.sourceTaskId ?? null,
  startedByAgentRequestId: run.startedByAgent?.requestId ?? null,
  createdAt: date(run.createdAt),
  updatedAt: date(run.updatedAt),
});

export const toCompany = (row: Row<typeof companies> & { companyId?: never }): Company => ({
  id: row.id,
  name: row.name,
  ownerUserId: row.ownerUserId,
  claimedLegacy: row.claimedLegacy,
  ceoAutoAssign: row.ceoAutoAssign,
  maxConcurrentAgents: row.maxConcurrentAgents,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromCompany = (company: Company): Row<typeof companies> => ({
  ...company,
  createdAt: date(company.createdAt),
  updatedAt: date(company.updatedAt),
});

/**
 * Ligne d'outil sans `company_id` : colonnes vides = champ absent (jamais `null` dans l'entité). Une ligne
 * `connector` laissée par l'ancien modèle (#290, sans migration) est IGNORÉE : `null`, jamais une erreur.
 */
export const toTool = (row: Row<typeof companyTools>): ToolRef | null => {
  if (row.kind === LEGACY_CONNECTOR_KIND) return null;
  return {
    id: row.id,
    kind: toKind(row.kind, TOOL_KINDS, "outil"),
    name: row.name,
    ...(row.path !== null && { path: row.path }),
  };
};

/** Colonnes de connecteur (transport, adresse, commande) : plus écrites, laissées à `null`. */
export const fromTool = (tool: ToolRef): Row<typeof companyTools> => ({
  id: tool.id,
  kind: tool.kind,
  name: tool.name,
  transport: null,
  url: null,
  command: null,
  path: tool.path ?? null,
});

const ROUTINE_STATUSES: readonly RoutineStatus[] = ["active", "paused"];

/** Destinataire lu en base : les trois colonnes sont cohérentes par CHECK ; sinon défaut de données. */
function toAssignee(row: Row<typeof routines>): RoutineAssignee {
  switch (row.assigneeKind) {
    case "agent":
      if (row.assigneeAgentId === null) throw new Error(`Routine ${row.id} : agent manquant.`);
      return { kind: "agent", agentId: row.assigneeAgentId };
    case "ceo":
      return { kind: "ceo" };
    case "workflow":
      if (row.assigneeWorkflowId === null) {
        throw new Error(`Routine ${row.id} : workflow manquant.`);
      }
      return { kind: "workflow", workflowId: row.assigneeWorkflowId };
    default:
      throw new Error(`Destinataire de routine inconnu en base : « ${row.assigneeKind} ».`);
  }
}

export const toRoutine = (row: Row<typeof routines>): Routine => ({
  id: row.id,
  title: row.title,
  description: row.description,
  officeId: row.officeId,
  assignee: toAssignee(row),
  schedule: row.schedule,
  timeZone: row.timeZone,
  startsAt: ms(row.startsAt),
  endsAt: row.endsAt === null ? null : ms(row.endsAt),
  missedPolicy: toKind(row.missedPolicy, MISSED_POLICIES, "politique de routine"),
  status: toKind(row.status, ROUTINE_STATUSES, "état de routine"),
  nextDueAt: row.nextDueAt === null ? null : ms(row.nextDueAt),
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromRoutine = (routine: Routine): Row<typeof routines> => ({
  id: routine.id,
  title: routine.title,
  description: routine.description,
  officeId: routine.officeId,
  assigneeKind: routine.assignee.kind,
  assigneeAgentId: routine.assignee.kind === "agent" ? routine.assignee.agentId : null,
  assigneeWorkflowId: routine.assignee.kind === "workflow" ? routine.assignee.workflowId : null,
  schedule: structuredClone(routine.schedule) as Row<typeof routines>["schedule"],
  timeZone: routine.timeZone,
  startsAt: date(routine.startsAt),
  endsAt: routine.endsAt === null ? null : date(routine.endsAt),
  missedPolicy: routine.missedPolicy,
  status: routine.status,
  nextDueAt: routine.nextDueAt === null ? null : date(routine.nextDueAt),
  createdAt: date(routine.createdAt),
  updatedAt: date(routine.updatedAt),
});

export const toRoutineSkip = (
  row: Pick<Row<typeof routineSkips>, "dueAt" | "reason" | "missedCount">,
): RoutineSkip => ({
  dueAt: ms(row.dueAt),
  reason: toKind(row.reason, ROUTINE_SKIP_REASONS, "échéance sautée"),
  missedCount: row.missedCount,
});

// --- Discussion avec le CEO (#126) ---------------------------------------------------------------

export const toConversation = (row: Row<typeof conversations>): Conversation => ({
  id: row.id,
  endedAt: row.endedAt === null ? null : ms(row.endedAt),
  lastSeq: row.lastSeq,
  lastReadSeq: row.lastReadSeq,
  summary: row.summary,
  summarizedThrough: row.summarizedThrough,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromConversation = (conversation: Conversation): Row<typeof conversations> => ({
  id: conversation.id,
  endedAt: conversation.endedAt === null ? null : date(conversation.endedAt),
  lastSeq: conversation.lastSeq,
  lastReadSeq: conversation.lastReadSeq,
  summary: conversation.summary,
  summarizedThrough: conversation.summarizedThrough,
  createdAt: date(conversation.createdAt),
  updatedAt: date(conversation.updatedAt),
});

const MESSAGE_AUTHORS = ["user", "ceo"] as const;

export const toConversationMessage = (
  row: Row<typeof conversationMessages>,
): ConversationMessage => ({
  id: row.id,
  conversationId: row.conversationId,
  seq: row.seq,
  author: toKind(row.author, MESSAGE_AUTHORS, "auteur de message"),
  content: row.content,
  proposal: row.proposal === null ? null : structuredClone(row.proposal),
  ...(row.requestId !== null && { requestId: row.requestId }),
  createdAt: ms(row.createdAt),
});

export const fromConversationMessage = (
  message: ConversationMessage,
): Row<typeof conversationMessages> => ({
  id: message.id,
  conversationId: message.conversationId,
  seq: message.seq,
  author: message.author,
  content: message.content,
  proposal: message.proposal === null ? null : structuredClone(message.proposal),
  requestId: message.requestId ?? null,
  createdAt: date(message.createdAt),
});

export const toAgentConversation = (row: Row<typeof agentConversations>): AgentConversation => ({
  id: row.id,
  agentId: row.agentId,
  endedAt: row.endedAt === null ? null : ms(row.endedAt),
  lastSeq: row.lastSeq,
  summary: row.summary,
  summarizedThrough: row.summarizedThrough,
  createdAt: ms(row.createdAt),
  updatedAt: ms(row.updatedAt),
});

export const fromAgentConversation = (
  conversation: AgentConversation,
): Row<typeof agentConversations> => ({
  ...conversation,
  endedAt: conversation.endedAt === null ? null : date(conversation.endedAt),
  createdAt: date(conversation.createdAt),
  updatedAt: date(conversation.updatedAt),
});

export const toAgentMessage = (row: Row<typeof agentConversationMessages>): AgentMessage => ({
  id: row.id,
  conversationId: row.conversationId,
  seq: row.seq,
  author: toKind(row.author, AGENT_MESSAGE_AUTHORS, "auteur de message"),
  content: row.content,
  ...(row.requestId !== null && { requestId: row.requestId }),
  createdAt: ms(row.createdAt),
});

export const fromAgentMessage = (message: AgentMessage): Row<typeof agentConversationMessages> => ({
  ...message,
  requestId: message.requestId ?? null,
  createdAt: date(message.createdAt),
});

const AGENT_MESSAGE_AUTHORS = ["user", "agent"] as const;
