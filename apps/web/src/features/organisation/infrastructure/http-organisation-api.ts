import {
  AGENT_CAPABILITIES,
  DELIVERABLE_KINDS,
  DELIVERABLE_ORIGINS,
  STEP_KINDS,
  isSkillLevel,
  isSkillName,
  type AgentCapability,
  type SkillLevel,
  type SkillLevels,
  type Id,
  type StepKind,
  type TaskFailureReason,
  type TaskUsage,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import type {
  AgentRevisionRequest,
  CeoAssignmentRequest,
  DeliverableFilters,
  DeliverablePage,
  HireAgentRequest,
  DuplicateAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskList,
  TaskStatusChange,
} from "../application/organisation-api";
import type { AlwaysAllowed } from "../application/always-allow-tool";
import type { AgentGroup, AgentGroupDraft } from "../domain/agent-group";
import type { Agent, AlwaysAllowGrant } from "../domain/agent";
import type { TaskDeliverable } from "../domain/deliverable";
import type { PendingQuestionItem } from "../application/list-pending-questions";
import type { CeoTeamMember } from "../domain/ceo-team";
import type { CustomProfileDraft } from "../domain/custom-profile";
import { MODEL_CHOICES, modelChoiceToModel, type ModelChoice } from "../domain/model-choice";
import { RECRUITMENT_CATEGORIES, type RecruitmentProfile } from "../domain/recruitment-catalogue";
import type { TaskAssignment, TaskResumption } from "../domain/dispatch";
import type { OrganisationContext } from "../domain/agent-task-creation";
import type { WorkflowContext } from "../domain/agent-workflow-actions";
import { isAmbiance } from "../domain/ambiance";
import type { BreakRoom } from "../domain/break-room";
import { floorSlot, type FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import type { OfficeGuideline } from "../domain/office-guideline";
import type { CapabilityLevels } from "../domain/tool-policy";
import { err, ok, type Result } from "../domain/result";
import type {
  AliveSession,
  ReportedSession,
  TaskCeoDecision,
  TaskRoutineLink,
  TaskCreatedByAgent,
  TaskDraft,
  PendingQuestion,
  TaskExchange,
  RejectionReason,
  TaskFailure,
  TaskStatus,
  TaskView,
} from "../domain/task";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import { INHERIT_TOOL_ACCESS, type ToolAccess } from "../domain/tool-access";
import { TOOL_KINDS, type ToolKind, type ToolRef } from "../domain/tool";

/** Sous-ensemble de `fetch` utilisé ici (injectable dans les tests). */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Au-delà, l'API est considérée indisponible (la page ne doit pas rester en chargement). */
const TIMEOUT_MS = 10_000;
const UNAVAILABLE: OrganisationApiFailure = { kind: "unavailable" };
const TOOL_APPROVALS: readonly ToolApprovalPolicy[] = ["ask_always", "auto_read_only"];

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;
const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isInteger = (value: unknown): value is number => Number.isInteger(value);
/** Couleur d'agent attendue par le domaine (`#rrggbb`). */
const isToolApproval = (value: unknown): value is ToolApprovalPolicy =>
  TOOL_APPROVALS.includes(value as ToolApprovalPolicy);
const COLOR = /^#[0-9a-fA-F]{6}$/;
const TASK_STATUSES: readonly TaskStatus[] = ["backlog", "todo", "in_progress", "review", "done"];
/** Pages de 200 tâches (plafond de l'API) ; au-delà de 50 pages la liste est tronquée. */
const TASK_PAGE_SIZE = 200;
const MAX_TASK_PAGES = 50;

/** Emplacement `{ x, y }` valide (entiers dans les bornes de l'étage), comme le domaine. */
function toSlot(raw: unknown): FloorSlot | null {
  if (!isObject(raw) || !isNumber(raw.x) || !isNumber(raw.y)) return null;
  const slot = floorSlot(raw.x, raw.y);
  return slot.ok ? slot.value : null;
}

/** Salle de pause (#250) : emplacement valide et date de création. */
function toBreakRoom(raw: unknown): BreakRoom | null {
  const slot = isObject(raw) ? toSlot(raw.slot) : null;
  return isObject(raw) && slot && isNumber(raw.createdAt)
    ? { slot, createdAt: raw.createdAt }
    : null;
}

/** Accès aux outils (#116) : absent (serveur plus ancien) = `inherit` ; une autre forme = `null`. */
function toToolAccess(raw: unknown): ToolAccess | null {
  if (raw === undefined) return INHERIT_TOOL_ACCESS;
  if (!isObject(raw)) return null;
  const keys = Object.keys(raw);
  if (raw.mode === "inherit" && keys.length === 1) return INHERIT_TOOL_ACCESS;
  const { toolIds } = raw;
  if (raw.mode === "explicit" && keys.length === 2 && Array.isArray(toolIds)) {
    return toolIds.every(isString) ? { mode: "explicit", toolIds: [...toolIds] } : null;
  }
  return null;
}

/** Consignes (#445) : absentes (serveur plus ancien) = aucune ; une autre forme = `null`. */
function toGuidelines(raw: unknown): OfficeGuideline[] | null {
  if (raw === undefined) return [];
  return Array.isArray(raw) ? mapAll(raw, toGuideline) : null;
}

function toGuideline(raw: unknown): OfficeGuideline | null {
  return isObject(raw) && isString(raw.id) && isString(raw.text)
    ? { id: raw.id, text: raw.text }
    : null;
}

function toOffice(raw: unknown): Office | null {
  if (!isObject(raw)) return null;
  const { id, kind, name, workingDirectory, seats, ambiance, createdAt, updatedAt } = raw;
  if (kind !== "standard" && kind !== "ceo") return null;
  if (!isString(id) || !isString(name) || !isString(workingDirectory)) return null;
  if (!isInteger(seats) || !isNumber(createdAt) || !isNumber(updatedAt)) return null;
  if (!isString(ambiance) || !isAmbiance(ambiance)) return null;
  const slot = toSlot(raw.slot);
  const toolAccess = toToolAccess(raw.toolAccess);
  const guidelines = toGuidelines(raw.guidelines);
  if (!slot || !toolAccess || !guidelines) return null;
  return {
    id,
    kind,
    name,
    workingDirectory,
    seats,
    slot,
    ambiance,
    toolAccess,
    guidelines,
    createdAt,
    updatedAt,
  };
}

/** Outils à demander (#69) : absents (agent d'avant) = pas de clé ; mal formés = `null`. */
function toRequestableTools(raw: unknown): { requestableTools?: string[] } | null {
  if (raw === undefined) return {};
  if (!Array.isArray(raw) || !raw.every(isString)) return null;
  return { requestableTools: [...raw] };
}

/** Niveaux par skill (#209) : absents = pas de clé ; mal formés (objet, nom de skill, niveau connu) = `null`. */
function toSkillLevels(raw: unknown): { skillLevels?: SkillLevels } | null {
  if (raw === undefined) return {};
  if (!isObject(raw) || Array.isArray(raw)) return null;
  const levels: Record<string, SkillLevel> = {};
  for (const [name, level] of Object.entries(raw)) {
    if (!isSkillName(name) || !isSkillLevel(level)) return null;
    levels[name] = level;
  }
  return { skillLevels: levels };
}

/** Droit accordé par « Toujours autoriser » (#207) : capacité ou connecteur, toujours en automatique. */
function toGrant(raw: unknown): AlwaysAllowGrant | null {
  if (!isObject(raw) || raw.level !== "auto") return null;
  if (raw.kind === "capability" && AGENT_CAPABILITIES.some((c) => c === raw.capability)) {
    return { kind: "capability", capability: raw.capability as AgentCapability, level: "auto" };
  }
  if (raw.kind === "connector" && isString(raw.server)) {
    return { kind: "connector", server: raw.server, level: "auto" };
  }
  if (raw.kind === "skill" && isSkillName(raw.skill)) {
    return { kind: "skill", skill: raw.skill, level: "auto" };
  }
  return null;
}

function toAgent(raw: unknown): Agent | null {
  if (!isObject(raw)) return null;
  const { id, kind, name, role, systemPrompt, allowedTools, toolApproval, model } = raw;
  const { officeId, appearance, createdAt, updatedAt } = raw;
  if (kind !== "hired" && kind !== "ceo") return null;
  if (!isString(id) || !isString(name) || !isString(role)) return null;
  if (!isString(systemPrompt) || !isString(model)) return null;
  if (!Array.isArray(allowedTools) || !allowedTools.every(isString)) return null;
  const requestableTools = toRequestableTools(raw.requestableTools);
  if (requestableTools === null) return null;
  const skillLevels = toSkillLevels(raw.skillLevels);
  if (skillLevels === null) return null;
  if (!isToolApproval(toolApproval)) return null;
  if (officeId !== null && !isString(officeId)) return null;
  if (!isObject(appearance) || !isString(appearance.color) || !COLOR.test(appearance.color)) {
    return null;
  }
  if (!isNumber(createdAt) || !isNumber(updatedAt)) return null;
  const toolAccess = toToolAccess(raw.toolAccess);
  if (!toolAccess) return null;
  // Absent (serveur d'avant #299) : aucun profil connu.
  const { profileId = null } = raw;
  if (profileId !== null && !isString(profileId)) return null;
  return {
    id,
    kind,
    profileId,
    name,
    role,
    systemPrompt,
    allowedTools,
    ...requestableTools,
    ...skillLevels,
    toolApproval,
    model,
    officeId,
    appearance: { color: appearance.color },
    toolAccess,
    createdAt,
    updatedAt,
  };
}

/** Profil de catalogue (intégré ou personnel) : forme exacte, sinon `null`. */
function toProfile(raw: unknown): RecruitmentProfile | null {
  if (!isObject(raw)) return null;
  const { id, category, createdByUser, jobTitle, pronoun, description, capabilities } = raw;
  if (!isString(id) || !isString(jobTitle) || !isString(description)) return null;
  if (!isString(category) || ![...RECRUITMENT_CATEGORIES, "custom"].includes(category)) return null;
  if (pronoun !== "elle" && pronoun !== "il" && pronoun !== "neutre") return null;
  if (
    !Array.isArray(capabilities) ||
    !capabilities.every((capability) =>
      (AGENT_CAPABILITIES as readonly unknown[]).includes(capability),
    )
  ) {
    return null;
  }
  const agent = toAgent({
    id,
    ...(isObject(raw.draft) ? raw.draft : {}),
    kind: "hired",
    officeId: null,
    createdAt: 0,
    updatedAt: 0,
  });
  if (!agent) return null;
  const { name, role, systemPrompt, allowedTools, requestableTools, toolApproval } = agent;
  const { model, appearance } = agent;
  return {
    id,
    category: category as RecruitmentProfile["category"],
    ...(createdByUser === true ? { createdByUser: true } : {}),
    jobTitle,
    pronoun,
    description,
    capabilities: [...capabilities],
    recommendedModel: MODEL_CHOICES.includes(raw.recommendedModel as ModelChoice)
      ? (raw.recommendedModel as ModelChoice)
      : "default",
    draft: {
      name,
      role,
      systemPrompt,
      allowedTools,
      ...(requestableTools !== undefined && { requestableTools }),
      toolApproval,
      model,
      appearance,
    },
  };
}

/** Outil effectif (#116) : les seuls champs d'un outil, sinon `null` ; un champ en trop n'est jamais conservé. */
export function toTool(raw: unknown): ToolRef | null {
  if (!isObject(raw)) return null;
  const { id, kind, name, path } = raw;
  if (!isString(id) || !isString(name)) return null;
  if (!TOOL_KINDS.includes(kind as ToolKind)) return null;
  if (path !== undefined && !isString(path)) return null;
  return {
    id,
    kind: kind as ToolKind,
    name,
    ...(path !== undefined && { path: path as string }),
  };
}

/** Outils d'une affectation : absents (serveur plus ancien) = aucun ; mal formés = `null`. */
function toTools(raw: unknown): ToolRef[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const tools = raw.map(toTool);
  return tools.every((tool) => tool !== null) ? tools : null;
}

/**
 * Catalogue des workflows et budgets d'une affectation (#213) : forme exacte, un champ en trop n'est
 * jamais conservé ; absent = rien (`undefined`), mal formé = `null`.
 */
function toWorkflowContext(raw: unknown): WorkflowContext | null | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw) || !Array.isArray(raw.catalog)) return null;
  if (typeof raw.truncated !== "boolean") return null;
  if (!isInteger(raw.remainingWorkflowCreations) || !isInteger(raw.remainingWorkflowStarts)) {
    return null;
  }
  const catalog: WorkflowContext["catalog"] = [];
  for (const entry of raw.catalog) {
    if (!isObject(entry)) return null;
    const { workflowId, name, description, stepCount, agentIds, needsRepair } = entry;
    if (!isString(workflowId) || !isString(name) || !isString(description)) return null;
    if (!isInteger(stepCount) || typeof needsRepair !== "boolean") return null;
    if (!Array.isArray(agentIds) || !agentIds.every(isString)) return null;
    catalog.push({
      workflowId,
      name,
      description,
      stepCount,
      agentIds: [...agentIds],
      needsRepair,
    });
  }
  return {
    catalog,
    truncated: raw.truncated,
    remainingWorkflowCreations: raw.remainingWorkflowCreations,
    remainingWorkflowStarts: raw.remainingWorkflowStarts,
  };
}

/**
 * Contexte d'organisation d'une affectation (#212) : forme exacte, un champ en trop n'est jamais
 * conservé ; absent = `{}` (rien à envoyer), mal formé = `null`.
 */
function toOrganisation(raw: unknown): { organisation?: OrganisationContext } | null {
  if (raw === undefined) return {};
  if (!isObject(raw) || !Array.isArray(raw.offices) || !Array.isArray(raw.team)) return null;
  if (!isInteger(raw.sourceDepth) || !isInteger(raw.remainingTaskCreations)) return null;
  const offices: OrganisationContext["offices"] = [];
  for (const office of raw.offices) {
    if (!isObject(office) || !isString(office.officeId) || !isString(office.name)) return null;
    offices.push({ officeId: office.officeId, name: office.name });
  }
  const team: OrganisationContext["team"] = [];
  for (const member of raw.team) {
    if (!isObject(member)) return null;
    const { agentId, name, role, officeId } = member;
    if (!isString(agentId) || !isString(name) || !isString(role) || !isString(officeId)) {
      return null;
    }
    team.push({ agentId, name, role, officeId });
  }
  const workflows = toWorkflowContext(raw.workflows);
  if (workflows === null) return null;
  return {
    organisation: {
      offices,
      team,
      sourceDepth: raw.sourceDepth,
      remainingTaskCreations: raw.remainingTaskCreations,
      ...(workflows !== undefined && { workflows }),
    },
  };
}

/** Affectation `task.assign` (sans `type`) plus les outils effectifs : forme exacte, sinon `null`. */
function toAssignment(raw: unknown): TaskAssignment | null {
  const session = toResumption(raw);
  if (session === null || !isObject(raw)) return null;
  const { prompt, stepKind } = raw;
  if (!isString(prompt)) return null;
  if (stepKind !== undefined && !STEP_KINDS.includes(stepKind as StepKind)) return null;
  return {
    ...session,
    prompt,
    ...(stepKind !== undefined && { stepKind: stepKind as StepKind }),
  };
}

/** Configuration de session d'une reprise (#423) : l'affectation, sans consigne ni sorte d'étape. */
function toResumption(raw: unknown): TaskResumption | null {
  if (!isObject(raw)) return null;
  const { taskId, attemptId, agent, workingDirectory } = raw;
  const tools = toTools(raw.tools);
  if (tools === null) return null;
  if (!isString(taskId) || !isString(attemptId)) return null;
  if (!isString(workingDirectory)) return null;
  if (!isObject(agent)) return null;
  const { id, name, systemPrompt, allowedTools, toolApproval, model } = agent;
  if (!isString(id) || !isString(name) || !isString(systemPrompt) || !isString(model)) return null;
  if (!Array.isArray(allowedTools) || !allowedTools.every(isString)) return null;
  const requestableTools = toRequestableTools(agent.requestableTools);
  if (requestableTools === null) return null;
  const skillLevels = toSkillLevels(agent.skillLevels);
  if (skillLevels === null) return null;
  const organisation = toOrganisation(raw.organisation);
  if (organisation === null) return null;
  if (!isToolApproval(toolApproval)) return null;
  return {
    taskId,
    attemptId,
    agent: {
      id,
      name,
      systemPrompt,
      allowedTools: [...allowedTools],
      ...requestableTools,
      ...skillLevels,
      toolApproval,
      model,
    },
    workingDirectory,
    ...organisation,
    tools,
  };
}

const USAGE_KEYS = [
  "inputTokens",
  "outputTokens",
  "cacheReadInputTokens",
  "cacheCreationInputTokens",
  "costUsd",
  "durationMs",
  "numTurns",
] as const;

function toUsage(raw: unknown): TaskUsage | null {
  if (!isObject(raw) || !USAGE_KEYS.every((key) => isNumber(raw[key]))) return null;
  const usage = Object.fromEntries(USAGE_KEYS.map((key) => [key, raw[key]]));
  return usage as unknown as TaskUsage;
}

/** Échec d'une tâche : `undefined` si la forme est inconnue (réponse mal formée). */
function toFailure(raw: unknown): TaskFailure | undefined {
  if (!isObject(raw) || !isString(raw.message)) return undefined;
  const { kind, message } = raw;
  if (kind === "failed" || kind === "rejected") {
    if (!isString(raw.reason)) return undefined;
    return kind === "failed"
      ? { kind, reason: raw.reason as TaskFailureReason, message }
      : { kind, reason: raw.reason as RejectionReason, message };
  }
  if (kind === "lost") {
    return isString(raw.attemptId)
      ? { kind, message, attemptId: raw.attemptId }
      : raw.attemptId === undefined
        ? { kind, message }
        : undefined;
  }
  if (kind === "running_elsewhere") {
    return isNumber(raw.since) ? { kind, message, since: raw.since } : undefined;
  }
  return undefined;
}

/** Membre de l'équipe du CEO (#88) ; `null` si un champ manque ou est invalide. */
function toCeoTeamMember(raw: unknown): CeoTeamMember | null {
  if (!isObject(raw)) return null;
  const { agentId, name, role, officeId, officeName, project, busy } = raw;
  if (!isString(agentId) || !isString(name) || !isString(role)) return null;
  if (!isString(officeId) || !isString(officeName) || !isString(project)) return null;
  if (typeof busy !== "boolean") return null;
  return { agentId, name, role, officeId, officeName, project, busy };
}

/** Décision du CEO d'une tâche (#88) ; `undefined` si la forme est invalide. */
function toCeoDecision(raw: unknown): TaskCeoDecision | undefined {
  if (!isObject(raw)) return undefined;
  const { agentId, reason, reformulatedPrompt, source, decidedAt } = raw;
  if (!isString(agentId) || !isString(reason) || !isNumber(decidedAt)) return undefined;
  if (reformulatedPrompt !== null && !isString(reformulatedPrompt)) return undefined;
  if (source !== "ceo" && source !== "user") return undefined;
  return { agentId, reason, reformulatedPrompt, source, decidedAt };
}

/** Lien d'une tâche avec sa routine (#122) ; `undefined` si la forme est invalide. */
function toRoutineLink(raw: unknown): TaskRoutineLink | undefined {
  if (!isObject(raw)) return undefined;
  const { routineId, dueAt, manual } = raw;
  if (!isString(routineId) || !isNumber(dueAt) || typeof manual !== "boolean") return undefined;
  return { routineId, dueAt, manual };
}

/** Trace d'une tâche créée par un agent (#212) ; `undefined` si la forme est invalide. */
function toCreatedByAgent(raw: unknown): TaskCreatedByAgent | undefined {
  if (!isObject(raw)) return undefined;
  const { agentId, sourceTaskId, depth, requestId } = raw;
  if (!isString(agentId) || !isString(sourceTaskId) || !isString(requestId)) return undefined;
  if (!isInteger(depth) || depth < 1) return undefined;
  return { agentId, sourceTaskId, depth, requestId };
}

/** Question en attente (#327) ; `undefined` si la forme est invalide. */
function toPendingQuestion(raw: unknown): PendingQuestion | undefined {
  if (!isObject(raw)) return undefined;
  const { text, askedAt, attemptId } = raw;
  if (!isString(text) || !isNumber(askedAt) || !isString(attemptId)) return undefined;
  return { text, askedAt, attemptId };
}

/** Question déjà répondue (#260) ; `null` si la forme est invalide. */
function toExchange(raw: unknown): TaskExchange | null {
  if (!isObject(raw)) return null;
  const { question, answer, askedAt, answeredAt } = raw;
  if (!isString(question) || !isString(answer)) return null;
  if (!isNumber(askedAt) || !isNumber(answeredAt)) return null;
  return { question, answer, askedAt, answeredAt };
}

/** Entrée de la liste des questions en attente (#262) ; `null` si un champ manque ou est invalide. */
function toPendingQuestionItem(raw: unknown): PendingQuestionItem | null {
  if (!isObject(raw)) return null;
  const { taskId, taskTitle, agentId, agentName, question, askedAt } = raw;
  if (!isString(taskId) || !isString(taskTitle) || !isString(agentId)) return null;
  if (!isString(agentName) || !isString(question) || !isNumber(askedAt)) return null;
  return { taskId, taskTitle, agentId, agentName, question, askedAt };
}

/** Tâche telle que l'API la renvoie (sans la tentative) ; `null` si un champ manque ou est invalide. */
export function toTask(raw: unknown): TaskView | null {
  if (!isObject(raw)) return null;
  const { id, title, description, status, officeId, agentId, result, feedback, reviewedResult } =
    raw;
  if (!isString(id) || !isString(title) || !isString(description)) return null;
  if (!isString(status) || !TASK_STATUSES.includes(status as TaskStatus)) return null;
  if (!isString(officeId) || (agentId !== null && !isString(agentId))) return null;
  // Absent (serveur plus ancien) : tâche confiée à un agent, ou au backlog.
  const groupId = raw.groupId ?? null;
  if (groupId !== null && !isString(groupId)) return null;
  if ((result !== null && !isString(result)) || (feedback !== null && !isString(feedback))) {
    return null;
  }
  if (reviewedResult !== null && !isString(reviewedResult)) return null;
  if (typeof raw.resultTruncated !== "boolean") return null;
  if (typeof raw.reviewedResultTruncated !== "boolean") return null;
  if (!isNumber(raw.createdAt) || !isNumber(raw.updatedAt)) return null;
  const ceoDecision = raw.ceoDecision === null ? null : toCeoDecision(raw.ceoDecision);
  if (ceoDecision === undefined) return null;
  // Absent (serveur plus ancien) : tâche saisie à la main.
  const routine = raw.routine == null ? null : toRoutineLink(raw.routine);
  if (routine === undefined) return null;
  // Absent (serveur plus ancien) : tâche qui n'a pas été créée par un agent.
  const createdByAgent = raw.createdByAgent == null ? null : toCreatedByAgent(raw.createdByAgent);
  if (createdByAgent === undefined) return null;
  // Absent (serveur plus ancien) : pas de date de fin.
  const completedAt = raw.completedAt ?? null;
  if (completedAt !== null && !isNumber(completedAt)) return null;
  // Absents (serveur plus ancien) : aucune question.
  const pendingQuestion =
    raw.pendingQuestion == null ? null : toPendingQuestion(raw.pendingQuestion);
  if (pendingQuestion === undefined) return null;
  const { exchanges: rawExchanges = [] } = raw;
  if (!Array.isArray(rawExchanges)) return null;
  const exchanges = rawExchanges.map(toExchange);
  if (!exchanges.every((exchange) => exchange !== null)) return null;
  // Absent (serveur plus ancien) : jamais en pause.
  const pausedAt = raw.pausedAt ?? null;
  if (pausedAt !== null && !isNumber(pausedAt)) return null;
  const failure = raw.failure === null ? null : toFailure(raw.failure);
  const usage = raw.usage === null ? null : toUsage(raw.usage);
  if (failure === undefined || (raw.usage !== null && usage === null)) return null;
  return {
    id,
    title,
    description,
    status: status as TaskStatus,
    officeId,
    agentId,
    groupId,
    result,
    resultTruncated: raw.resultTruncated,
    failure,
    usage,
    feedback,
    reviewedResult,
    reviewedResultTruncated: raw.reviewedResultTruncated,
    pausedAt,
    pendingQuestion,
    exchanges,
    ceoDecision,
    routine,
    createdByAgent,
    completedAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

/** Livrable (#124) reçu du serveur : métadonnées, type et origine connus ; sinon `null`. */
function toDeliverable(raw: unknown): TaskDeliverable | null {
  if (!isObject(raw)) return null;
  const { id, taskId, agentId, officeId, workingDirectory, path, kind, title, bytes, origin } = raw;
  if (!isString(id) || !isString(taskId) || !isString(officeId)) return null;
  if (!isString(workingDirectory) || !isString(path) || !isString(title)) return null;
  if (agentId !== null && !isString(agentId)) return null;
  if (!isInteger(bytes) || bytes < 0 || !isNumber(raw.createdAt)) return null;
  if (!isString(kind) || !(DELIVERABLE_KINDS as readonly string[]).includes(kind)) return null;
  if (!isString(origin) || !(DELIVERABLE_ORIGINS as readonly string[]).includes(origin)) {
    return null;
  }
  return {
    id,
    taskId,
    agentId,
    officeId,
    workingDirectory,
    path,
    kind: kind as TaskDeliverable["kind"],
    title,
    bytes,
    origin: origin as TaskDeliverable["origin"],
    createdAt: raw.createdAt,
  };
}

/** Événement du domaine → DTO relayé à `POST /api/bridge-events` (`resultTruncated` devient `truncated`). */
function toBridgeEvent(event: TaskLifecycleEvent): Json {
  const { taskId, agentId, attemptId } = event;
  switch (event.type) {
    case "started":
      return { type: "task.started", taskId, agentId, attemptId };
    case "completed":
      return {
        type: "task.completed",
        taskId,
        agentId,
        attemptId,
        result: event.result,
        truncated: event.resultTruncated,
        usage: event.usage,
        ...(event.verdict === undefined ? {} : { verdict: { ...event.verdict } }),
        // Métadonnées des livrables (#124), jamais leur contenu ; le serveur les revalide.
        ...(event.deliverables === undefined ? {} : { deliverables: [...event.deliverables] }),
      };
    case "failed":
      return {
        type: "task.failed",
        taskId,
        agentId,
        attemptId,
        reason: event.reason,
        message: event.message,
        ...(event.usage === null ? {} : { usage: event.usage }),
      };
    case "question":
      return { type: "task.question", taskId, agentId, attemptId, question: event.question };
    case "paused":
      return { type: "task.paused", taskId, agentId, attemptId };
    case "rejected":
      return {
        type: "task.rejected",
        taskId,
        agentId,
        attemptId,
        reason: event.reason,
        message: event.message,
      };
  }
}

/** Corps d'erreur `{ error: { code, message, field? } }` de l'API, ou `null` s'il est illisible. */
function toRejection(body: unknown): OrganisationApiFailure | null {
  if (!isObject(body) || !isObject(body.error)) return null;
  const { code, message, field } = body.error;
  if (!isString(code) || !isString(message)) return null;
  return { kind: "rejected", code, message, ...(isString(field) ? { field } : {}) };
}

/**
 * Convertit chaque élément ; `null` si l'un est mal formé, si deux éléments ont le même `id` ou la
 * même clé d'unicité supplémentaire (`uniqueKey`, ex. l'emplacement d'un bureau).
 */
function mapAll<T extends { id: string }>(
  raw: unknown,
  convert: (item: unknown) => T | null,
  uniqueKey?: (item: T) => string,
): T[] | null {
  if (!Array.isArray(raw)) return null;
  const items = raw.map(convert);
  if (!items.every((item): item is T => item !== null)) return null;
  const distinct = (key: (item: T) => string) => new Set(items.map(key)).size === items.length;
  if (!distinct((item) => item.id)) return null;
  return uniqueKey === undefined || distinct(uniqueKey) ? items : null;
}

const groupPath = (groupId: Id) => `/api/groups/${encodeURIComponent(groupId)}`;

const taskPath = (taskId: Id) => `/api/tasks/${encodeURIComponent(taskId)}`;

/** Groupe d'agents (#414) ; `null` si la réponse est mal formée. */
function toAgentGroup(raw: unknown): AgentGroup | null {
  if (!isObject(raw)) return null;
  const { id, officeId, name, memberIds, createdAt, updatedAt } = raw;
  if (!isString(id) || !isString(officeId) || !isString(name)) return null;
  if (!Array.isArray(memberIds) || !memberIds.every(isString)) return null;
  if (!isInteger(createdAt) || !isInteger(updatedAt)) return null;
  return { id, officeId, name, memberIds: [...memberIds], createdAt, updatedAt };
}

/** Champ par champ : rien d'autre qu'une tâche et sa tentative ne part au serveur. */
const toAliveDto = (alive: readonly AliveSession[]) =>
  alive.map(({ taskId, attemptId }) => ({ taskId, attemptId }));

/** Adapter sortant : l'API locale de l'Organisation par `fetch` (même origine par défaut). */
export class HttpOrganisationApi implements OrganisationApi {
  constructor(
    private readonly fetchFn: FetchLike,
    private readonly baseUrl = "",
  ) {}

  async listOffices(): Promise<Result<readonly Office[], OrganisationApiFailure>> {
    const body = await this.read("/api/offices");
    const offices = isObject(body)
      ? mapAll(body.offices, toOffice, ({ slot }) => `${slot.x},${slot.y}`)
      : null;
    return offices ? ok(offices) : err(UNAVAILABLE);
  }

  async listAgents(): Promise<Result<readonly Agent[], OrganisationApiFailure>> {
    const body = await this.read("/api/agents");
    const agents = isObject(body) ? mapAll(body.agents, toAgent) : null;
    return agents ? ok(agents) : err(UNAVAILABLE);
  }

  async listFreeSlots(): Promise<Result<readonly FloorSlot[], OrganisationApiFailure>> {
    const body = await this.read("/api/offices/free-slots");
    const slots =
      isObject(body) && Array.isArray(body.slots) ? body.slots.map((raw) => toSlot(raw)) : null;
    if (!slots || !slots.every((slot) => slot !== null)) return err(UNAVAILABLE);
    // Jamais vide (l'étage a toujours une cellule libre) ni de doublon : sinon, réponse suspecte.
    const distinct = new Set(slots.map((slot) => `${slot.x},${slot.y}`)).size === slots.length;
    return slots.length > 0 && distinct ? ok(slots) : err(UNAVAILABLE);
  }

  async createOffice(draft: OfficeDraft): Promise<Result<Office, OrganisationApiFailure>> {
    const body = await this.send("POST", "/api/offices", draft, "la création a été refusée");
    if (!body.ok) return body;
    const office = isObject(body.value) ? toOffice(body.value.office) : null;
    return office ? ok(office) : err(UNAVAILABLE);
  }

  async updateOffice(
    officeId: Id,
    changes: OfficeChanges,
  ): Promise<Result<Office, OrganisationApiFailure>> {
    const body = await this.send(
      "PATCH",
      `/api/offices/${encodeURIComponent(officeId)}`,
      changes,
      "la modification a été refusée",
    );
    if (!body.ok) return body;
    const office = isObject(body.value) ? toOffice(body.value.office) : null;
    return office ? ok(office) : err(UNAVAILABLE);
  }

  addOfficeGuideline(officeId: Id, text: string) {
    return this.sendGuideline("POST", officeId, "", { text });
  }

  reviseOfficeGuideline(officeId: Id, guidelineId: Id, text: string) {
    return this.sendGuideline("PATCH", officeId, `/${encodeURIComponent(guidelineId)}`, { text });
  }

  removeOfficeGuideline(officeId: Id, guidelineId: Id) {
    return this.sendGuideline("DELETE", officeId, `/${encodeURIComponent(guidelineId)}`);
  }

  private async sendGuideline(
    method: "POST" | "PATCH" | "DELETE",
    officeId: Id,
    suffix: string,
    payload?: { text: string },
  ): Promise<Result<Office, OrganisationApiFailure>> {
    const body = await this.send(
      method,
      `/api/offices/${encodeURIComponent(officeId)}/guidelines${suffix}`,
      payload,
      "la consigne a été refusée",
    );
    if (!body.ok) return body;
    const office = isObject(body.value) ? toOffice(body.value.office) : null;
    return office ? ok(office) : err(UNAVAILABLE);
  }

  async closeOffice(officeId: Id): Promise<Result<void, OrganisationApiFailure>> {
    const body = await this.send(
      "DELETE",
      `/api/offices/${encodeURIComponent(officeId)}`,
      undefined,
      "la fermeture a été refusée",
    );
    return body.ok ? ok(undefined) : body;
  }

  async listGroups(): Promise<Result<readonly AgentGroup[], OrganisationApiFailure>> {
    const body = await this.read("/api/groups");
    const groups = isObject(body) ? mapAll(body.groups, toAgentGroup) : null;
    return groups ? ok(groups) : err(UNAVAILABLE);
  }

  createGroup(officeId: Id, draft: AgentGroupDraft) {
    const path = `/api/offices/${encodeURIComponent(officeId)}/groups`;
    return this.sendGroup("POST", path, draft, "la création a été refusée");
  }

  updateGroup(groupId: Id, changes: Partial<AgentGroupDraft>) {
    return this.sendGroup("PATCH", groupPath(groupId), changes, "la modification a été refusée");
  }

  async deleteGroup(groupId: Id): Promise<Result<void, OrganisationApiFailure>> {
    const path = groupPath(groupId);
    const body = await this.send("DELETE", path, undefined, "la suppression a été refusée");
    return body.ok ? ok(undefined) : body;
  }

  private async sendGroup(
    method: "POST" | "PATCH",
    path: string,
    payload: Partial<AgentGroupDraft>,
    refusal: string,
  ): Promise<Result<AgentGroup, OrganisationApiFailure>> {
    const body = await this.send(method, path, payload, refusal);
    if (!body.ok) return body;
    const group = isObject(body.value) ? toAgentGroup(body.value.group) : null;
    return group ? ok(group) : err(UNAVAILABLE);
  }

  async getBreakRoom(): Promise<Result<BreakRoom | null, OrganisationApiFailure>> {
    const body = await this.read("/api/break-room");
    if (!isObject(body)) return err(UNAVAILABLE);
    if (body.breakRoom === null) return ok(null);
    const room = toBreakRoom(body.breakRoom);
    return room ? ok(room) : err(UNAVAILABLE);
  }

  async addBreakRoom(slot: FloorSlot): Promise<Result<BreakRoom, OrganisationApiFailure>> {
    const body = await this.send("POST", "/api/break-room", { slot }, "l'ajout a été refusé");
    if (!body.ok) return body;
    const room = isObject(body.value) ? toBreakRoom(body.value.breakRoom) : null;
    return room ? ok(room) : err(UNAVAILABLE);
  }

  async removeBreakRoom(): Promise<Result<void, OrganisationApiFailure>> {
    const body = await this.send(
      "DELETE",
      "/api/break-room",
      undefined,
      "la suppression a été refusée",
    );
    return body.ok ? ok(undefined) : body;
  }

  async listCatalogue(): Promise<Result<readonly RecruitmentProfile[], OrganisationApiFailure>> {
    const body = await this.read("/api/catalogue");
    // Un profil invalide est ignoré seul : il ne rend pas tout le catalogue indisponible.
    const raw =
      isObject(body) && Array.isArray(body.profiles) ? (body.profiles as unknown[]) : null;
    const valid = raw?.filter((item) => toProfile(item) !== null);
    const profiles = valid ? mapAll(valid, toProfile) : null;
    return profiles ? ok(profiles) : err(UNAVAILABLE);
  }

  async createCustomProfile(
    draft: CustomProfileDraft,
  ): Promise<Result<RecruitmentProfile, OrganisationApiFailure>> {
    const body = await this.send("POST", "/api/catalogue", draft, "la création a été refusée");
    if (!body.ok) return body;
    const profile = isObject(body.value) ? toProfile(body.value.profile) : null;
    return profile ? ok(profile) : err(UNAVAILABLE);
  }

  async hireAgent(request: HireAgentRequest): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send("POST", "/api/agents", request, "le recrutement a été refusé");
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async duplicateAgent(
    sourceId: Id,
    request: DuplicateAgentRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      `/api/agents/${encodeURIComponent(sourceId)}/duplicate`,
      request,
      "la duplication a été refusée",
    );
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async reviseAgent(
    agentId: Id,
    { changes, officeId }: AgentRevisionRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send(
      "PATCH",
      `/api/agents/${encodeURIComponent(agentId)}`,
      { ...changes, ...(officeId === undefined ? {} : { officeId }) },
      "la modification a été refusée",
    );
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async changeAgentModel(
    agentId: Id,
    choice: ModelChoice,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send(
      "PATCH",
      `/api/agents/${encodeURIComponent(agentId)}`,
      { model: modelChoiceToModel(choice) },
      "le changement de modèle a été refusé",
    );
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async restrictAgent(
    agentId: Id,
    capabilities: readonly AgentCapability[],
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      `/api/agents/${encodeURIComponent(agentId)}/restriction`,
      { capabilities },
      "la restriction a été refusée",
    );
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async setAgentPermissions(
    agentId: Id,
    levels: CapabilityLevels | undefined,
    skillLevels?: SkillLevels,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send(
      "PUT",
      `/api/agents/${encodeURIComponent(agentId)}/permissions`,
      {
        ...(levels !== undefined && { levels }),
        ...(skillLevels !== undefined && { skillLevels }),
      },
      "le réglage des droits a été refusé",
    );
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async alwaysAllow(
    agentId: Id,
    tool: string,
    skill?: string,
  ): Promise<Result<AlwaysAllowed, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      `/api/agents/${encodeURIComponent(agentId)}/permissions/always-allow`,
      { tool, ...(skill !== undefined && { skill }) },
      "« Toujours autoriser » a été refusé",
    );
    if (!body.ok) return body;
    if (!isObject(body.value)) return err(UNAVAILABLE);
    const agent = toAgent(body.value.agent);
    const grant = toGrant(body.value.grant);
    return agent && grant ? ok({ agent, grant }) : err(UNAVAILABLE);
  }

  async dismissAgent(agentId: Id): Promise<Result<void, OrganisationApiFailure>> {
    const body = await this.send(
      "DELETE",
      `/api/agents/${encodeURIComponent(agentId)}`,
      undefined,
      "le renvoi a été refusé",
    );
    return body.ok ? ok(undefined) : body;
  }

  /**
   * Toutes les pages de `GET /api/tasks` (200 par page) : une page en échec rend la liste indisponible.
   * Au plafond de pages, ce qui est chargé est renvoyé et signalé (`truncated`) : une liste incomplète
   * vaut mieux qu'un tableau vide, et le plafond ne protège que d'une boucle sans fin.
   */
  async listTasks(): Promise<Result<TaskList, OrganisationApiFailure>> {
    const tasks: TaskView[] = [];
    let offset: number | null = 0;
    let truncated = false;
    for (let page = 0; offset !== null; page += 1) {
      if (page >= MAX_TASK_PAGES) {
        truncated = true;
        break;
      }
      const body = await this.read(`/api/tasks?limit=${TASK_PAGE_SIZE}&offset=${offset}`);
      if (!isObject(body) || !Array.isArray(body.tasks)) return err(UNAVAILABLE);
      const converted = body.tasks.map(toTask);
      if (!converted.every((task): task is TaskView => task !== null)) return err(UNAVAILABLE);
      tasks.push(...converted);
      const next: unknown = body.nextOffset;
      if (next !== null && !(isInteger(next) && next > offset)) return err(UNAVAILABLE);
      offset = next;
    }
    return new Set(tasks.map((task) => task.id)).size === tasks.length
      ? ok({ tasks, truncated })
      : err(UNAVAILABLE);
  }

  async listDeliverables(
    filters: DeliverableFilters,
  ): Promise<Result<DeliverablePage, OrganisationApiFailure>> {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) {
      if (value !== undefined && value !== "") params.set(name, String(value));
    }
    const query = params.toString();
    const body = await this.read(`/api/deliverables${query === "" ? "" : `?${query}`}`);
    if (!isObject(body) || !Array.isArray(body.deliverables)) return err(UNAVAILABLE);
    const converted = body.deliverables.map(toDeliverable);
    if (!converted.every((item): item is TaskDeliverable => item !== null)) return err(UNAVAILABLE);
    const next: unknown = body.nextOffset;
    if (next !== null && !isInteger(next)) return err(UNAVAILABLE);
    return ok({ deliverables: converted, nextOffset: next });
  }

  createTask(request: TaskCreationRequest): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask("POST", "/api/tasks", request, "la création a été refusée");
  }

  updateTask(
    taskId: Id,
    changes: Partial<TaskDraft>,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask("PATCH", taskPath(taskId), changes, "la modification a été refusée");
  }

  assignTask(taskId: Id, agentId: Id): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask("PATCH", taskPath(taskId), { agentId }, "l'affectation a été refusée");
  }

  assignTaskToGroup(taskId: Id, groupId: Id): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask("PATCH", taskPath(taskId), { groupId }, "l'affectation a été refusée");
  }

  assignTaskFromCeo(
    taskId: Id,
    request: CeoAssignmentRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    const { agentId, reason, reformulatedPrompt, source } = request;
    return this.sendTask(
      "POST",
      `${taskPath(taskId)}/ceo-assignment`,
      {
        agentId,
        reason,
        ...(reformulatedPrompt === undefined ? {} : { reformulatedPrompt }),
        ...(source === undefined ? {} : { source }),
      },
      "la décision du CEO a été refusée",
    );
  }

  async listCeoTeam(): Promise<Result<readonly CeoTeamMember[], OrganisationApiFailure>> {
    const body = await this.read("/api/ceo/team");
    const raw = isObject(body) && Array.isArray(body.team) ? (body.team as unknown[]) : null;
    const converted = raw?.map(toCeoTeamMember) ?? null;
    if (!converted || !converted.every((member) => member !== null)) return err(UNAVAILABLE);
    const team = converted;
    const distinct = new Set(team.map((member) => member.agentId)).size === team.length;
    return distinct ? ok(team) : err(UNAVAILABLE);
  }

  unassignTask(taskId: Id): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask(
      "PATCH",
      taskPath(taskId),
      { agentId: null },
      "le retrait de l'agent a été refusé",
    );
  }

  changeTaskStatus(
    taskId: Id,
    change: TaskStatusChange,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask(
      "POST",
      `${taskPath(taskId)}/transitions`,
      change,
      "le changement de statut a été refusé",
    );
  }

  answerQuestion(
    taskId: Id,
    { attemptId, answer }: QuestionAnswerRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.sendTask(
      "POST",
      `${taskPath(taskId)}/answer`,
      { attemptId, answer },
      "la réponse a été refusée",
    );
  }

  async listPendingQuestions(): Promise<
    Result<readonly PendingQuestionItem[], OrganisationApiFailure>
  > {
    const body = await this.read("/api/tasks/pending-questions");
    if (!isObject(body) || !Array.isArray(body.questions)) return err(UNAVAILABLE);
    const questions = body.questions.map(toPendingQuestionItem);
    return questions.every((item) => item !== null) ? ok(questions) : err(UNAVAILABLE);
  }

  async deleteTask(taskId: Id): Promise<Result<void, OrganisationApiFailure>> {
    const body = await this.send(
      "DELETE",
      taskPath(taskId),
      undefined,
      "la suppression a été refusée",
    );
    return body.ok ? ok(undefined) : body;
  }

  async relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      "/api/bridge-events",
      toBridgeEvent(event),
      "le relais a été refusé",
    );
    if (!body.ok) return body;
    const outcome = isObject(body.value) ? body.value.outcome : null;
    return outcome === "applied" || outcome === "ignored" ? ok({ outcome }) : err(UNAVAILABLE);
  }

  async claimTasks(
    capacity: number,
    alive?: readonly AliveSession[],
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      "/api/tasks/dispatch",
      { capacity, ...(alive && { alive: toAliveDto(alive) }) },
      "la réservation a été refusée",
    );
    if (!body.ok) return body;
    const raw = isObject(body.value) ? body.value.assignments : null;
    if (!Array.isArray(raw)) return err(UNAVAILABLE);
    const assignments = raw.map(toAssignment);
    if (!assignments.every((assignment) => assignment !== null)) return err(UNAVAILABLE);
    // Une tâche n'est affectée qu'une fois par réponse : un doublon rend la réponse suspecte.
    const distinct = new Set(assignments.map((assignment) => assignment.taskId)).size;
    return distinct === assignments.length ? ok(assignments) : err(UNAVAILABLE);
  }

  async resumeTask(
    taskId: Id,
    capacity: number,
  ): Promise<Result<TaskResumption, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      `${taskPath(taskId)}/resume`,
      { capacity },
      "la reprise a été refusée",
    );
    if (!body.ok) return body;
    const resumption = isObject(body.value) ? toResumption(body.value.resumption) : null;
    return resumption?.taskId === taskId ? ok(resumption) : err(UNAVAILABLE);
  }

  async reconcile(
    alive: readonly ReportedSession[],
  ): Promise<Result<{ readonly lost: readonly Id[] }, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      "/api/tasks/reconcile",
      {
        alive: alive.map(({ taskId, attemptId, paused }) => ({
          taskId,
          attemptId,
          ...(paused ? { paused } : {}),
        })),
      },
      "la réconciliation a été refusée",
    );
    if (!body.ok) return body;
    const lost = isObject(body.value) ? body.value.lost : null;
    return Array.isArray(lost) && lost.every(isString) ? ok({ lost }) : err(UNAVAILABLE);
  }

  /** Écriture dont la réponse de succès est `{ task }`. */
  private async sendTask(
    method: "POST" | "PATCH",
    path: string,
    payload: unknown,
    refusal: string,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    const body = await this.send(method, path, payload, refusal);
    if (!body.ok) return body;
    const task = isObject(body.value) ? toTask(body.value.task) : null;
    return task ? ok(task) : err(UNAVAILABLE);
  }

  /**
   * Écriture JSON (POST, PUT, PATCH, DELETE) : le corps d'un succès (`null` pour un 204), sinon l'échec.
   * 503 (API désactivée), erreurs serveur, réseau et délai : indisponible (la requête a pu aboutir :
   * l'appelant relit la liste) ; un refus 4xx porte le message de l'API.
   */
  private async send(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    payload: unknown,
    refusal: string,
  ): Promise<Result<unknown, OrganisationApiFailure>> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        cache: "no-store",
        ...(payload === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return err(UNAVAILABLE);
    }
    const body = await response.json().catch(() => null);
    if (response.ok) return ok(body);
    if (response.status >= 500) return err(UNAVAILABLE);
    return err(
      toRejection(body) ?? {
        kind: "rejected",
        code: "unexpected_response",
        message: `Réponse inattendue : ${refusal}.`,
      },
    );
  }

  /** JSON d'une lecture réussie ; `null` pour tout échec (réseau, statut d'erreur, JSON invalide). */
  private async read(path: string): Promise<unknown> {
    try {
      const response = await this.fetchFn(`${this.baseUrl}${path}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }
}
