import type { AgentConversation, AgentMessage } from "../../domain/agent-conversation";
import type { AppCommand, SessionToolRef } from "@open-space/shared/contracts";
import type { ActivityEntry } from "../../domain/activity";
import type { TaskDeliverable } from "../../domain/deliverable";
import type { CeoTeamMember } from "../../domain/ceo-team";
import type { Conversation, ConversationMessage } from "../../domain/conversation";
import type { Company } from "../../domain/company";
import type { Agent } from "../../domain/agent";
import type { AgentGroup } from "../../domain/agent-group";
import type { TaskAssignment, TaskResumption } from "../../domain/dispatch";
import type { RecruitmentProfile } from "../../domain/recruitment-catalogue";
import type { CompanyTemplate } from "../../domain/company-template";
import { findRecruitmentProfile } from "../../domain/recruitment-catalogue";
import type { BreakRoom } from "../../domain/break-room";
import type { FloorSlot } from "../../domain/floor-slot";
import type { Office } from "../../domain/office";
import type { RoutineHistoryEntry } from "../../application/get-routine-history";
import type { RoutineView } from "../../application/routine-view";
import { approximateTimeLabel, isCostly, summarizeSchedule } from "../../domain/routine-summary";
import type { ToolRef } from "../../domain/tool";
import { toSessionToolRefs } from "../../infrastructure/session-tool-ref";
import type { ToolAccess } from "../../domain/tool-access";
import type { Task } from "../../domain/task";
import type { Continuation, Workflow, WorkflowStep } from "../../domain/workflow";
import {
  STOPPED_BY_USER_MESSAGE,
  TOO_MANY_LOOPS_MESSAGE,
  isAwaitingDispatch,
  type WorkflowRun,
} from "../../domain/workflow-run";

// Entité → JSON camelCase, horodatages en ms epoch (comme le protocole). Chaque champ est listé :
// un champ ajouté plus tard à une entité n'est jamais exposé par accident.

export const slotDto = (slot: FloorSlot) => ({ x: slot.x, y: slot.y });

/** Salle de pause (#250). */
export const breakRoomDto = (room: BreakRoom) => ({
  slot: slotDto(room.slot),
  createdAt: room.createdAt,
});

/** Accès aux outils (#116) : identifiants seulement, copiés. */
const toolAccessDto = (access: ToolAccess) =>
  access.mode === "inherit"
    ? { mode: "inherit" as const }
    : { mode: "explicit" as const, toolIds: [...access.toolIds] };

/** Outil (#116) : seulement les champs renseignés, jamais de secret ni de `null`. */
export const toolDto = (tool: ToolRef) => ({
  id: tool.id,
  kind: tool.kind,
  name: tool.name,
  ...(tool.path !== undefined && { path: tool.path }),
});

export const officeDto = (office: Office) => ({
  id: office.id,
  kind: office.kind,
  name: office.name,
  workingDirectory: office.workingDirectory,
  seats: office.seats,
  slot: slotDto(office.slot),
  ambiance: office.ambiance,
  toolAccess: toolAccessDto(office.toolAccess),
  guidelines: office.guidelines.map(({ id, text }) => ({ id, text })),
  createdAt: office.createdAt,
  updatedAt: office.updatedAt,
});

export const agentGroupDto = (group: AgentGroup) => ({
  id: group.id,
  officeId: group.officeId,
  name: group.name,
  memberIds: [...group.memberIds],
  createdAt: group.createdAt,
  updatedAt: group.updatedAt,
});

/** L'identifiant du propriétaire (compte Clerk) n'est jamais exposé. */
export const companyDto = (company: Company) => ({
  id: company.id,
  name: company.name,
  claimedLegacy: company.claimedLegacy,
  ceoAutoAssign: company.ceoAutoAssign,
  maxConcurrentAgents: company.maxConcurrentAgents,
  createdAt: company.createdAt,
  updatedAt: company.updatedAt,
});

export const agentDto = (agent: Agent) => ({
  id: agent.id,
  kind: agent.kind,
  name: agent.name,
  role: agent.role,
  systemPrompt: agent.systemPrompt,
  allowedTools: [...agent.allowedTools],
  ...(agent.requestableTools !== undefined && { requestableTools: [...agent.requestableTools] }),
  ...(agent.skillLevels !== undefined && {
    skillLevels: Object.fromEntries(
      Object.entries(agent.skillLevels).filter(([, level]) => level !== undefined),
    ),
  }),
  toolApproval: agent.toolApproval,
  model: agent.model,
  officeId: agent.officeId,
  profileId: agent.profileId,
  appearance: { color: agent.appearance.color },
  toolAccess: toolAccessDto(agent.toolAccess),
  createdAt: agent.createdAt,
  updatedAt: agent.updatedAt,
});

export const taskDto = (task: Task) => ({
  id: task.id,
  title: task.title,
  description: task.description,
  status: task.status,
  officeId: task.officeId,
  agentId: task.agentId,
  /** Groupe d'agents (#415) à qui la tâche est confiée ; `agentId` est alors le membre qui l'a prise. */
  groupId: task.groupId,
  result: task.result,
  resultTruncated: task.resultTruncated,
  failure: task.failure,
  usage: task.usage,
  feedback: task.feedback,
  reviewedResult: task.reviewedResult,
  reviewedResultTruncated: task.reviewedResultTruncated,
  /** Mise en pause par l'utilisateur (#423, ms epoch), ou `null`. */
  pausedAt: task.pausedAt,
  /** Question de l'agent (#327) qui attend une réponse : `{ text, askedAt, attemptId }`, ou `null`. */
  pendingQuestion: task.pendingQuestion === null ? null : { ...task.pendingQuestion },
  /** Questions déjà répondues (#260), de la plus ancienne à la plus récente. */
  exchanges: task.exchanges.map((exchange) => ({ ...exchange })),
  ceoDecision: task.ceoDecision,
  /** Routine (#122) qui a créé la tâche : `{ routineId, dueAt, manual }`, ou `null`. */
  routine: task.routine,
  /** Agent (#212) qui a créé la tâche : `{ agentId, sourceTaskId, depth, requestId }`, ou `null`. */
  createdByAgent: task.createdByAgent === null ? null : { ...task.createdByAgent },
  completedAt: task.completedAt,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
});

/** Forme exacte attendue par le bridge : `ceo.decide.team` (vérifiée à la compilation). */
type CeoTeamWire = Extract<AppCommand, { type: "ceo.decide" }>["team"];

export const ceoTeamDto = (team: readonly CeoTeamMember[]): CeoTeamWire =>
  team.map((member) => ({
    agentId: member.agentId,
    name: member.name,
    role: member.role,
    officeId: member.officeId,
    officeName: member.officeName,
    project: member.project,
    busy: member.busy,
  }));

export const activityDto = (entry: ActivityEntry) => ({
  id: entry.id,
  at: entry.at,
  kind: entry.kind,
  officeId: entry.officeId,
  agentId: entry.agentId,
  taskId: entry.taskId,
  message: entry.message,
});

/**
 * Livrable (#124) : métadonnées seulement, champ par champ (jamais de contenu). `workingDirectory` et
 * `path` suffisent au navigateur pour demander la lecture au bridge (`deliverable.read`).
 */
export const deliverableDto = (deliverable: TaskDeliverable) => ({
  id: deliverable.id,
  taskId: deliverable.taskId,
  agentId: deliverable.agentId,
  officeId: deliverable.officeId,
  workingDirectory: deliverable.workingDirectory,
  path: deliverable.path,
  kind: deliverable.kind,
  title: deliverable.title,
  bytes: deliverable.bytes,
  origin: deliverable.origin,
  createdAt: deliverable.createdAt,
});

/** Forme exacte attendue par le bridge : `task.assign` sans son `type` (vérifié à la compilation). */
type TaskAssignWire = Omit<Extract<AppCommand, { type: "task.assign" }>, "type">;

/** Forme exacte de `task.resume` sans son `type` (vérifié à la compilation). */
type TaskResumeWire = Omit<Extract<AppCommand, { type: "task.resume" }>, "type">;

/**
 * Affectation renvoyée au navigateur : la forme de `task.assign`, outils effectifs de l'agent
 * compris (#116). Le navigateur les relit en `ToolRef` (champs à plat) ; ils sont déjà conformes aux
 * références du protocole (#117), qu'il en tire au lancement.
 */
export const assignmentDto = (
  assignment: TaskAssignment,
): TaskAssignWire & { tools: SessionToolRef[] } => ({
  ...resumptionDto(assignment),
  prompt: assignment.prompt,
  ...(assignment.stepKind !== undefined && { stepKind: assignment.stepKind }),
});

/** Reprise d'une tâche en pause (#423) : l'affectation, sans consigne ni sorte d'étape. */
export const resumptionDto = (
  assignment: TaskResumption,
): TaskResumeWire & { tools: SessionToolRef[] } => ({
  taskId: assignment.taskId,
  attemptId: assignment.attemptId,
  agent: {
    id: assignment.agent.id,
    name: assignment.agent.name,
    systemPrompt: assignment.agent.systemPrompt,
    allowedTools: [...assignment.agent.allowedTools],
    ...(assignment.agent.requestableTools !== undefined && {
      requestableTools: [...assignment.agent.requestableTools],
    }),
    ...(assignment.agent.skillLevels !== undefined && {
      skillLevels: { ...assignment.agent.skillLevels },
    }),
    toolApproval: assignment.agent.toolApproval,
    model: assignment.agent.model,
  },
  workingDirectory: assignment.workingDirectory,
  ...(assignment.organisation !== undefined && {
    organisation: {
      offices: assignment.organisation.offices.map((office) => ({ ...office })),
      team: assignment.organisation.team.map((member) => ({ ...member })),
      sourceDepth: assignment.organisation.sourceDepth,
      remainingTaskCreations: assignment.organisation.remainingTaskCreations,
      ...(assignment.organisation.workflows !== undefined && {
        workflows: {
          catalog: assignment.organisation.workflows.catalog.map((workflow) => ({
            workflowId: workflow.workflowId,
            name: workflow.name,
            description: workflow.description,
            stepCount: workflow.stepCount,
            agentIds: [...workflow.agentIds],
            needsRepair: workflow.needsRepair,
          })),
          truncated: assignment.organisation.workflows.truncated,
          remainingWorkflowCreations: assignment.organisation.workflows.remainingWorkflowCreations,
          remainingWorkflowStarts: assignment.organisation.workflows.remainingWorkflowStarts,
        },
      }),
    },
  }),
  tools: toSessionToolRefs(assignment.tools),
});

/** Profil de catalogue (intégré ou personnel), tel que le navigateur le lit. */
export const profileDto = (profile: RecruitmentProfile) => ({
  id: profile.id,
  category: profile.category,
  createdByUser: profile.createdByUser === true,
  jobTitle: profile.jobTitle,
  pronoun: profile.pronoun,
  description: profile.description,
  capabilities: [...profile.capabilities],
  recommendedModel: profile.recommendedModel,
  draft: {
    name: profile.draft.name,
    role: profile.draft.role,
    systemPrompt: profile.draft.systemPrompt,
    allowedTools: [...profile.draft.allowedTools],
    ...(profile.draft.requestableTools !== undefined && {
      requestableTools: [...profile.draft.requestableTools],
    }),
    toolApproval: profile.draft.toolApproval,
    model: profile.draft.model,
    appearance: { color: profile.draft.appearance.color },
  },
});

/** Modèle d'entreprise (#85) : agents résolus depuis la boutique (nom, rôle, couleur), sans prompt. */
export const companyTemplateDto = (template: CompanyTemplate) => ({
  id: template.id,
  name: template.name,
  description: template.description,
  icon: template.icon,
  offices: template.offices.map((office) => ({
    key: office.key,
    name: office.name,
    ambiance: office.ambiance,
    agents: office.profileIds.flatMap((profileId) => {
      const profile = findRecruitmentProfile(profileId);
      return profile
        ? [
            {
              profileId,
              name: profile.draft.name,
              role: profile.draft.role,
              color: profile.draft.appearance.color,
            },
          ]
        : [];
    }),
  })),
});

const continuationDto = (next: Continuation) =>
  next.kind === "end" ? { kind: "end" as const } : { kind: "step" as const, stepId: next.stepId };

const workflowStepDto = (step: WorkflowStep) => {
  const base = {
    id: step.id,
    type: step.type,
    title: step.title,
    instructions: step.instructions,
    agentId: step.agentId,
    // Présent seulement pour une étape confiée à un groupe (#417).
    ...(step.groupId ? { groupId: step.groupId } : {}),
  };
  return step.type === "work"
    ? { ...base, next: continuationDto(step.next) }
    : { ...base, onOk: continuationDto(step.onOk), onKo: continuationDto(step.onKo) };
};

/** Workflow (#71) : `origin` dit s'il est par défaut (`builtin`, dates à 0) ou à l'entreprise. */
export const workflowDto = (workflow: Workflow) => ({
  id: workflow.id,
  origin: workflow.origin,
  name: workflow.name,
  description: workflow.description,
  startStepId: workflow.startStepId,
  maxLoops: workflow.maxLoops,
  steps: workflow.steps.map(workflowStepDto),
  /** Agent (#213) qui a créé le workflow : `{ agentId, sourceTaskId, requestId }`, ou `null`. */
  createdByAgent: workflow.createdByAgent === null ? null : { ...workflow.createdByAgent },
  createdAt: workflow.createdAt,
  updatedAt: workflow.updatedAt,
});

const stopMessages = {
  too_many_loops: TOO_MANY_LOOPS_MESSAGE,
  user: STOPPED_BY_USER_MESSAGE,
} as const;

/**
 * Exécution d'un workflow (#73) telle que l'interface la suit : état, étape courante, tours de
 * correction, affectation, étapes (instantané) et historique. Ni le contexte transmis à l'étape
 * suivante ni les remarques en attente (détails du moteur).
 */
export const workflowRunDto = (run: WorkflowRun, current = true) => ({
  id: run.id,
  taskId: run.taskId,
  workflowId: run.workflowId,
  status: run.status,
  stopReason: run.stopReason,
  /** Motif lisible de l'arrêt (« Trop de corrections : à vous de décider »), `null` sinon. */
  stopMessage: run.stopReason === null ? null : stopMessages[run.stopReason],
  pauseMessage: run.pauseMessage,
  currentStepId: run.currentStepId,
  /** L'étape courante attend d'être envoyée à l'ordinateur. */
  awaitingDispatch: isAwaitingDispatch(run),
  /** Le bridge a confirmé le démarrage de la session de la dernière étape réservée. */
  launched: run.history.at(-1)?.launchedAt != null,
  /** L'exécution explique encore la tâche (`isCurrentRun`) ; faux : une ancienne exécution. */
  current,
  loops: run.loops,
  maxLoops: run.maxLoops,
  steps: run.steps.map(workflowStepDto),
  history: run.history.map((record) => ({
    stepId: record.stepId,
    agentId: record.agentId,
    attemptId: record.attemptId,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    issue: record.issue,
    result: record.result,
    resultTruncated: record.resultTruncated,
    verdict:
      record.verdict === null
        ? null
        : {
            outcome: record.verdict.outcome,
            comment: record.verdict.comment,
            missing: record.verdict.missing,
          },
    failure: record.failure,
    ...(record.invalidCommand && { invalidCommand: record.invalidCommand }),
  })),
  /** Agent (#213) qui a lancé l'exécution : `{ agentId, sourceTaskId, requestId }`, ou `null`. */
  startedByAgent: run.startedByAgent === null ? null : { ...run.startedByAgent },
  createdAt: run.createdAt,
  updatedAt: run.updatedAt,
});

/**
 * Routine (#122) : ses champs, plus ce que la liste affiche — résumé du planning en français
 * (`summary`, `approximateTime` « vers 8:00 »), les trois prochaines exécutions (`nextRuns`, vide en
 * pause), le dernier résultat, l'estimation d'exécutions par semaine et l'alerte de coût. Tout vient
 * du domaine : le navigateur peut recalculer les mêmes valeurs pendant le réglage.
 */
export const routineDto = ({
  routine,
  nextRuns,
  lastResult,
  blocked,
  runsPerWeek,
}: RoutineView) => {
  return {
    id: routine.id,
    title: routine.title,
    description: routine.description,
    officeId: routine.officeId,
    assignee: routine.assignee,
    schedule: routine.schedule,
    timeZone: routine.timeZone,
    startsAt: routine.startsAt,
    endsAt: routine.endsAt,
    missedPolicy: routine.missedPolicy,
    status: routine.status,
    nextDueAt: routine.nextDueAt,
    summary: summarizeSchedule(routine.schedule, routine.timeZone),
    approximateTime: approximateTimeLabel(routine.schedule, routine.timeZone),
    nextRuns,
    lastResult,
    blocked,
    runsPerWeek,
    costly: isCostly(runsPerWeek),
    createdAt: routine.createdAt,
    updatedAt: routine.updatedAt,
  };
};

export const routineHistoryEntryDto = (entry: RoutineHistoryEntry) =>
  entry.kind === "task"
    ? {
        kind: entry.kind,
        dueAt: entry.dueAt,
        task: taskDto(entry.task),
        // Absent hors workflow : `undefined` disparaît du JSON.
        workflowProgress: entry.workflowProgress,
      }
    : {
        kind: entry.kind,
        dueAt: entry.dueAt,
        reason: entry.reason,
        missedCount: entry.missedCount,
      };

// --- Discussion avec le CEO (#126) ---------------------------------------------------------------

/** Sans le résumé : détail interne du contexte envoyé au CEO, jamais affiché. */
export const conversationDto = (conversation: Conversation) => ({
  id: conversation.id,
  createdAt: conversation.createdAt,
  updatedAt: conversation.updatedAt,
  endedAt: conversation.endedAt,
  lastSeq: conversation.lastSeq,
  lastReadSeq: conversation.lastReadSeq,
});

/**
 * Un message ; `proposal` : `{ task, decision }`, `{ routine, decision }` (#223),
 * `{ recruitment, decision }` (#302) ou `null`. `decision.status` vaut `pending`, `accepted` (avec
 * `taskId`, `routineId` ou `agentId` et `agentName`, et `at`) ou `declined` (avec `at`).
 */
export const conversationMessageDto = (message: ConversationMessage) => ({
  id: message.id,
  conversationId: message.conversationId,
  seq: message.seq,
  author: message.author,
  content: message.content,
  proposal: message.proposal,
  createdAt: message.createdAt,
});

export const agentConversationDto = (conversation: AgentConversation) => ({
  id: conversation.id,
  agentId: conversation.agentId,
  createdAt: conversation.createdAt,
  updatedAt: conversation.updatedAt,
  endedAt: conversation.endedAt,
});

export const agentMessageDto = (message: AgentMessage) => ({
  id: message.id,
  conversationId: message.conversationId,
  seq: message.seq,
  author: message.author,
  content: message.content,
  createdAt: message.createdAt,
});
