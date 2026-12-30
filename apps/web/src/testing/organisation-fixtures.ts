import type { Agent } from "@/features/organisation/domain/agent";
import type { AgentGroup } from "@/features/organisation/domain/agent-group";
import type { ActivityEntry } from "@/features/organisation/domain/activity";
import type { TaskDeliverable } from "@/features/organisation/domain/deliverable";
import type { Office } from "@/features/organisation/domain/office";
import type { CustomProfile } from "@/features/organisation/domain/custom-profile";
import type {
  Conversation,
  ConversationMessage,
} from "@/features/organisation/domain/conversation";
import type { Routine } from "@/features/organisation/domain/routine";
import type { RoutineListing } from "@/features/organisation/application/routine-api";
import type { Task } from "@/features/organisation/domain/task";
import type { ToolRef } from "@/features/organisation/domain/tool";
import type { Workflow } from "@/features/organisation/domain/workflow";
import type { WorkflowRun } from "@/features/organisation/domain/workflow-run";
import type {
  RunHistoryEntry,
  WorkflowRunView,
} from "@/features/organisation/application/workflow-run-api";

/** Entités de test valides (littéraux : les tests de dépôts ne passent pas par les fabriques). */
export const officeFixture = (override: Partial<Office> = {}): Office => ({
  id: "office-1",
  kind: "standard",
  name: "Open Space",
  workingDirectory: "open-space",
  seats: 3,
  slot: { x: 0, y: 0 },
  ambiance: "light_wood",
  toolAccess: { mode: "inherit" },
  guidelines: [],
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const agentFixture = (override: Partial<Agent> = {}): Agent => ({
  id: "agent-1",
  kind: "hired",
  profileId: null,
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "Tu es Ada.",
  allowedTools: ["Read", "Grep"],
  toolApproval: "auto_read_only",
  model: "",
  officeId: "office-1",
  appearance: { color: "#aabbcc" },
  toolAccess: { mode: "inherit" },
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const agentGroupFixture = (override: Partial<AgentGroup> = {}): AgentGroup => ({
  id: "group-1",
  officeId: "office-1",
  name: "Développeurs",
  memberIds: ["agent-1"],
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

/** Plugin local valide : un outil de l'entreprise (depuis #290, un outil est un plugin ou le navigateur). */
export const toolFixture = (override: Partial<ToolRef> = {}): ToolRef => ({
  id: "docs",
  kind: "plugin",
  name: "Documentation",
  path: "plugins/docs",
  ...override,
});

export const taskFixture = (override: Partial<Task> = {}): Task => ({
  id: "task-1",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: "office-1",
  agentId: "agent-1",
  groupId: null,
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
  attempt: null,
  pausedAt: null,
  feedback: null,
  reviewedResult: null,
  reviewedResultTruncated: false,
  pendingQuestion: null,
  exchanges: [],
  ceoDecision: null,
  routine: null,
  createdByAgent: null,
  completedAt: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const customProfileFixture = (override: Partial<CustomProfile> = {}): CustomProfile => ({
  id: "profile-1",
  name: "Léa",
  jobTitle: "Relectrice",
  instructions: "Tu relis.",
  capabilities: ["read"],
  model: "haiku",
  color: "#3b82f6",
  createdAt: 1,
  ...override,
});

/** Workflow personnel valide : écrire, puis relire (si ce n'est pas bon, corriger puis relire). */
export const workflowFixture = (override: Partial<Workflow> = {}): Workflow => ({
  id: "workflow-1",
  origin: "custom",
  name: "Mon workflow",
  description: "Écrire puis relire.",
  startStepId: "write",
  maxLoops: 3,
  steps: [
    {
      id: "write",
      type: "work",
      title: "Écrire",
      instructions: "Écris la fonctionnalité.",
      agentId: "agent-1",
      next: { kind: "step", stepId: "review" },
    },
    {
      id: "review",
      type: "check",
      title: "Relire",
      instructions: "Relis le code.",
      agentId: "agent-1",
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "fix" },
    },
    {
      id: "fix",
      type: "work",
      title: "Corriger",
      instructions: "Corrige selon la relecture.",
      agentId: "agent-1",
      next: { kind: "step", stepId: "review" },
    },
  ],
  createdByAgent: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

export const activityFixture = (override: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: "entry-1",
  at: 1,
  kind: "office.opened",
  officeId: null,
  agentId: null,
  taskId: null,
  message: "Bureau ouvert : Open Space",
  ...override,
});

/** Affectation de tâche valide (forme de `task.assign`, sans `type`). */
export const assignmentFixture = (
  taskId = "task-1",
  override: Partial<import("@/features/organisation/domain/dispatch").TaskAssignment> = {},
): import("@/features/organisation/domain/dispatch").TaskAssignment => ({
  taskId,
  attemptId: `attempt-${taskId}`,
  agent: {
    id: "agent-1",
    name: "Ada",
    systemPrompt: "Tu es Ada.",
    allowedTools: ["Read"],
    toolApproval: "auto_read_only",
    model: "",
  },
  workingDirectory: "open-space",
  prompt: "Écrire",
  tools: [],
  ...override,
});

const USAGE = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 10,
  numTurns: 1,
};
export const completedFixture = (taskId: string, agentId = "agent-1") =>
  ({
    type: "completed",
    taskId,
    agentId,
    attemptId: `attempt-${taskId}`,
    result: "ok",
    resultTruncated: false,
    usage: USAGE,
  }) as const;
export const failedFixture = (taskId: string, agentId = "agent-1") =>
  ({
    type: "failed",
    taskId,
    agentId,
    attemptId: `attempt-${taskId}`,
    reason: "execution_error",
    message: "boum",
    usage: null,
  }) as const;
export const startedFixture = (taskId: string, agentId = "agent-1") =>
  ({ type: "started", taskId, agentId, attemptId: `attempt-${taskId}` }) as const;

/** Exécution de workflow valide (étape « write » en attente de répartition, chaque étape tenue par `agent-1`). */
export const workflowRunFixture = (override: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: "run-1",
  taskId: "task-1",
  workflowId: "workflow-1",
  steps: workflowFixture().steps,
  maxLoops: 3,
  currentStepId: "write",
  currentAttemptId: null,
  loops: 0,
  status: "running",
  stopReason: null,
  pauseMessage: null,
  pendingKoComment: null,
  lastWork: null,
  history: [],
  startedByAgent: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

/** Exécution telle que l'API la renvoie (`workflowRunDto`) : étape « write » en cours de session. */
export const workflowRunViewFixture = (
  override: Partial<WorkflowRunView> = {},
): WorkflowRunView => ({
  id: "run-1",
  taskId: "task-1",
  workflowId: "workflow-1",
  status: "running",
  stopReason: null,
  stopMessage: null,
  pauseMessage: null,
  currentStepId: "write",
  awaitingDispatch: false,
  launched: true,
  current: true,
  loops: 0,
  maxLoops: 3,
  steps: workflowFixture().steps,
  history: [],
  startedByAgent: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

/** Une étape de l'historique d'une exécution (par défaut : « write » en cours). */
export const runHistoryFixture = (override: Partial<RunHistoryEntry> = {}): RunHistoryEntry => ({
  stepId: "write",
  agentId: "agent-1",
  attemptId: "attempt-1",
  startedAt: 1,
  finishedAt: null,
  issue: "running",
  result: null,
  resultTruncated: false,
  verdict: null,
  failure: null,
  ...override,
});

export const deliverableFixture = (override: Partial<TaskDeliverable> = {}): TaskDeliverable => ({
  id: "deliverable-1",
  taskId: "task-1",
  agentId: "agent-1",
  officeId: "office-1",
  workingDirectory: "open-space",
  path: "docs/plan.md",
  kind: "markdown",
  title: "Plan",
  bytes: 120,
  origin: "created",
  createdAt: 1,
  ...override,
});

/** Routine valide : chaque lundi à 8:00 (Paris), confiée à l'agent `agent-1`. */
export const routineFixture = (override: Partial<Routine> = {}): Routine => ({
  id: "routine-1",
  title: "Rapport hebdomadaire",
  description: "Prépare le rapport de la semaine.",
  officeId: "office-1",
  assignee: { kind: "agent", agentId: "agent-1" },
  schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
  timeZone: "Europe/Paris",
  startsAt: 1,
  endsAt: null,
  missedPolicy: "run_once",
  status: "active",
  nextDueAt: 1_000,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

/** Routine telle que l'API la liste : ses champs, le résumé en français, les prochaines exécutions et le coût. */
export const routineListingFixture = (override: Partial<RoutineListing> = {}): RoutineListing => ({
  ...routineFixture(),
  summary: "Chaque lundi à 8:00",
  approximateTime: "vers 8:00",
  nextRuns: [],
  lastResult: null,
  blocked: null,
  runsPerWeek: 1,
  costly: false,
  ...override,
});

/** Conversation ouverte et vide avec le CEO (#126). */
export const conversationFixture = (override: Partial<Conversation> = {}): Conversation => ({
  id: "conv-1",
  createdAt: 1,
  updatedAt: 1,
  endedAt: null,
  lastSeq: 0,
  lastReadSeq: 0,
  summary: "",
  summarizedThrough: 0,
  ...override,
});

/** Message de l'utilisateur, sans proposition. */
export const conversationMessageFixture = (
  override: Partial<ConversationMessage> = {},
): ConversationMessage => ({
  id: "msg-1",
  conversationId: "conv-1",
  seq: 1,
  author: "user",
  content: "Où en est l'équipe ?",
  proposal: null,
  createdAt: 1,
  ...override,
});
