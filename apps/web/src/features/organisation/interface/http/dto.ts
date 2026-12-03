import type { AppCommand } from "@open-space/shared/contracts";
import type { ActivityEntry } from "../../domain/activity";
import type { CeoTeamMember } from "../../domain/ceo-team";
import type { Company } from "../../domain/company";
import type { Agent } from "../../domain/agent";
import type { TaskAssignment } from "../../domain/dispatch";
import type { RecruitmentProfile } from "../../domain/recruitment-catalogue";
import type { CompanyTemplate } from "../../domain/company-template";
import { findRecruitmentProfile } from "../../domain/recruitment-catalogue";
import type { FloorSlot } from "../../domain/floor-slot";
import type { Office } from "../../domain/office";
import type { Task } from "../../domain/task";
import type { Continuation, Workflow, WorkflowStep } from "../../domain/workflow";

// Entité → JSON camelCase, horodatages en ms epoch (comme le protocole). Chaque champ est listé :
// un champ ajouté plus tard à une entité n'est jamais exposé par accident.

export const slotDto = (slot: FloorSlot) => ({ x: slot.x, y: slot.y });

export const officeDto = (office: Office) => ({
  id: office.id,
  kind: office.kind,
  name: office.name,
  workingDirectory: office.workingDirectory,
  seats: office.seats,
  slot: slotDto(office.slot),
  ambiance: office.ambiance,
  createdAt: office.createdAt,
  updatedAt: office.updatedAt,
});

/** L'identifiant du propriétaire (compte Clerk) n'est jamais exposé. */
export const companyDto = (company: Company) => ({
  id: company.id,
  name: company.name,
  claimedLegacy: company.claimedLegacy,
  ceoAutoAssign: company.ceoAutoAssign,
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
  toolApproval: agent.toolApproval,
  model: agent.model,
  officeId: agent.officeId,
  appearance: { color: agent.appearance.color },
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
  result: task.result,
  resultTruncated: task.resultTruncated,
  failure: task.failure,
  usage: task.usage,
  feedback: task.feedback,
  reviewedResult: task.reviewedResult,
  reviewedResultTruncated: task.reviewedResultTruncated,
  ceoDecision: task.ceoDecision,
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

/** Forme exacte attendue par le bridge : `task.assign` sans son `type` (vérifié à la compilation). */
type TaskAssignWire = Omit<Extract<AppCommand, { type: "task.assign" }>, "type">;

export const assignmentDto = (assignment: TaskAssignment): TaskAssignWire => ({
  taskId: assignment.taskId,
  attemptId: assignment.attemptId,
  agent: {
    id: assignment.agent.id,
    name: assignment.agent.name,
    systemPrompt: assignment.agent.systemPrompt,
    allowedTools: [...assignment.agent.allowedTools],
    toolApproval: assignment.agent.toolApproval,
    model: assignment.agent.model,
  },
  workingDirectory: assignment.workingDirectory,
  prompt: assignment.prompt,
  ...(assignment.stepKind !== undefined && { stepKind: assignment.stepKind }),
});

/** Profil de catalogue (intégré ou personnel), tel que le navigateur le lit. */
export const profileDto = (profile: RecruitmentProfile) => ({
  id: profile.id,
  category: profile.category,
  createdByUser: profile.createdByUser === true,
  jobTitle: profile.jobTitle,
  pronoun: profile.pronoun,
  description: profile.description,
  expectedApprovalTools: [...profile.expectedApprovalTools],
  draft: {
    name: profile.draft.name,
    role: profile.draft.role,
    systemPrompt: profile.draft.systemPrompt,
    allowedTools: [...profile.draft.allowedTools],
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
    role: step.role,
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
  createdAt: workflow.createdAt,
  updatedAt: workflow.updatedAt,
});
