import {
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_WORKFLOWS,
  MAX_WORKFLOWS_CREATED_PER_TASK,
  MAX_WORKFLOW_STARTS_PER_TASK,
  type AgentWorkflowCreation,
  type AgentWorkflowStart,
  type Id,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { AgentGroup } from "./agent-group";
import {
  CONTROL_OR_BIDI,
  CONTROL_OR_BIDI_EXCEPT_NEWLINE,
  checkAgentSource,
  type AgentTaskRefusal,
} from "./agent-task-creation";
import type { OrganisationError } from "./errors";
import { err, ok, type Result } from "./result";
import type { Task } from "./task";
import {
  createWorkflow,
  groupOfStep,
  stepsToRepair,
  workflowAgentChecker,
  workflowGroupChecker,
  type Workflow,
  type WorkflowDraft,
} from "./workflow";
import { agentOfStep, checkStepAgent, currentStep, type WorkflowRun } from "./workflow-run";

// Règles des workflows qu'un agent crée ou lance (#213, protocole v24), dans la continuité de la
// création de tâche (#212) : le serveur fait foi, il revérifie tout ce que le bridge a contrôlé. Un
// agent crée un workflow de l'entreprise (brouillon complet) et lance un workflow existant sur une
// tâche qu'il a lui-même créée depuis sa tâche en cours. Fonctions pures.

/** Demande de création d'un workflow (`agent.action`, `create_workflow`). */
export interface AgentWorkflowCreationRequest {
  /** Clé d'idempotence : une demande, un workflow, même relayée par plusieurs onglets. */
  readonly requestId: string;
  /** Tâche source (celle en cours de l'agent). */
  readonly taskId: Id;
  /** Tentative de la tâche source qui demande. */
  readonly attemptId: Id;
  /** Agent qui demande (agent de la tâche source). */
  readonly agentId: Id;
  readonly action: AgentWorkflowCreation;
}

/** Demande de lancement d'un workflow sur une tâche cible (`agent.action`, `start_workflow`). */
export interface AgentWorkflowStartRequest {
  readonly requestId: string;
  readonly taskId: Id;
  readonly attemptId: Id;
  readonly agentId: Id;
  readonly action: AgentWorkflowStart;
}

/** Créations de workflow encore permises depuis une tâche source qui en compte déjà `createdCount`. */
export const remainingWorkflowCreations = (createdCount: number): number =>
  Math.max(0, MAX_WORKFLOWS_CREATED_PER_TASK - createdCount);

/** Lancements encore permis depuis une tâche source qui en compte déjà `startedCount`. */
export const remainingWorkflowStarts = (startedCount: number): number =>
  Math.max(0, MAX_WORKFLOW_STARTS_PER_TASK - startedCount);

const refusal = (code: AgentTaskRefusal["code"], message: string): AgentTaskRefusal => ({
  code,
  message,
});

/** Message rendu au modèle : le champ puis le message du domaine, « « champ » : message ». */
const fieldMessage = (field: string, message: string): string => `« ${field} » : ${message}`;

const invalidField = (field: string, message: string): Result<never, AgentTaskRefusal> =>
  err(refusal("invalid_action", fieldMessage(field, message)));

/** Refus du domaine des workflows (champ + message) rendu au modèle. */
const draftRefusal = (error: OrganisationError): Result<never, AgentTaskRefusal> =>
  "field" in error
    ? invalidField(error.field, error.message)
    : err(refusal("invalid_action", error.message));

/**
 * Premier caractère de contrôle du brouillon (le bridge les neutralise ; le serveur, qui fait foi,
 * refuse ceux qui lui parviennent quand même). Nom et titres tiennent sur une ligne ; description et
 * consignes peuvent en avoir plusieurs.
 */
function controlCharacterField(draft: AgentWorkflowCreation): string | null {
  if (CONTROL_OR_BIDI.test(draft.name)) return "name";
  if (CONTROL_OR_BIDI_EXCEPT_NEWLINE.test(draft.description)) return "description";
  for (const [index, step] of draft.steps.entries()) {
    if (CONTROL_OR_BIDI.test(step.title)) return `steps.${index}.title`;
    if (CONTROL_OR_BIDI_EXCEPT_NEWLINE.test(step.instructions))
      return `steps.${index}.instructions`;
  }
  return null;
}

/**
 * Crée le workflow de l'entreprise qu'un agent demande, ou refuse avec un code du noyau partagé.
 * Ordre : tâche source (en cours, tentative, agent, profondeur), budget, puis le brouillon lui-même :
 * textes sans caractère de contrôle, invariants du domaine (`checkWorkflowDraft`, agents des étapes
 * embauchés dans l'entreprise, CEO exclu), chaque agent rangé dans un bureau. Le premier refus du
 * domaine est rendu avec son champ.
 */
export function createAgentWorkflow(
  { id, now }: { id: Id; now: number },
  request: AgentWorkflowCreationRequest,
  context: {
    /** Tâche source (`null` : introuvable). */
    readonly source: Task | null;
    /** Workflows déjà créés depuis la tâche source, toutes tentatives confondues. */
    readonly createdCount: number;
    /** Agents de l'entreprise. */
    readonly agents: readonly Agent[];
  },
): Result<Workflow, AgentTaskRefusal> {
  const checked = checkAgentSource(context.source, request);
  if (!checked.ok) return checked;
  const source = checked.value;
  if (context.createdCount >= MAX_WORKFLOWS_CREATED_PER_TASK) {
    return err(
      refusal(
        "budget_exhausted",
        `Au plus ${MAX_WORKFLOWS_CREATED_PER_TASK} workflows peuvent être créés depuis une même tâche.`,
      ),
    );
  }

  const { action } = request;
  const dirty = controlCharacterField(action);
  if (dirty !== null) return invalidField(dirty, "Ne doit contenir aucun caractère de contrôle.");

  const draft: WorkflowDraft = {
    name: action.name,
    description: action.description,
    steps: action.steps,
    startStepId: action.startStepId,
    maxLoops: action.maxLoops,
  };
  const created = createWorkflow({ id, now }, draft, workflowAgentChecker(context.agents));
  if (!created.ok) return draftRefusal(created.error);

  // Un agent d'étape doit pouvoir tenir l'étape : embauché (vérifié) et rangé dans un bureau.
  for (const [index, step] of action.steps.entries()) {
    const field = `steps.${index}.agentId`;
    const agent = checkStepAgent(
      context.agents.find((candidate) => candidate.id === step.agentId),
      field,
    );
    if (!agent.ok) return draftRefusal(agent.error);
  }
  return ok({
    ...created.value,
    createdByAgent: {
      agentId: request.agentId,
      sourceTaskId: source.id,
      requestId: request.requestId,
    },
  });
}

/**
 * Agent de la première étape d'une exécution lancée par un agent (#213), celui chez qui la tâche part
 * « En cours » : l'agent du premier enregistrement de l'historique, sinon celui de l'étape courante
 * (encore la première). Sert à rejouer l'issue d'une demande déjà traitée.
 * Première étape confiée à un groupe (#417) : personne ne la tient encore, mais le protocole attend un
 * agent ; on annonce le membre qui passerait en premier (à défaut, celui qui a lancé).
 */
export function firstStepAgentId(
  run: WorkflowRun,
  groups: readonly Pick<AgentGroup, "id" | "memberIds">[] = [],
): Id {
  const step = currentStep(run);
  const groupId = groupOfStep(step);
  const started = run.history[0]?.agentId;
  if (started !== undefined || groupId === null) return started ?? agentOfStep(run, step);
  const first = groups.find((group) => group.id === groupId)?.memberIds[0];
  return (first ?? run.startedByAgent?.agentId) as Id;
}

/** Refus du lancement quand le budget de lancements de la tâche source est épuisé. */
export function checkWorkflowStartBudget(startedCount: number): AgentTaskRefusal | null {
  return startedCount >= MAX_WORKFLOW_STARTS_PER_TASK
    ? refusal(
        "budget_exhausted",
        `Au plus ${MAX_WORKFLOW_STARTS_PER_TASK} workflows peuvent être lancés depuis une même tâche.`,
      )
    : null;
}

/**
 * Tâche lançable par l'agent : créée par `create_task` depuis la MÊME tâche source (jamais la tâche
 * source elle-même, ni une tâche de l'utilisateur ou d'une autre source), au Backlog ou À faire, sans
 * workflow en cours. `null` : lançable.
 */
export function checkLaunchableTarget(
  source: Pick<Task, "id">,
  target: Task | null,
  hasActiveRun: boolean,
): AgentTaskRefusal | null {
  const notLaunchable = (message: string) => refusal("task_not_launchable", message);
  if (!target) return notLaunchable("Cette tâche n'existe pas dans l'entreprise.");
  if (target.id === source.id) {
    return notLaunchable("Un workflow ne se lance pas sur la tâche en cours de l'agent.");
  }
  if (target.createdByAgent?.sourceTaskId !== source.id) {
    return notLaunchable(
      "Un workflow ne se lance que sur une tâche créée depuis la tâche en cours de l'agent.",
    );
  }
  if (target.status !== "backlog" && target.status !== "todo") {
    return notLaunchable("Un workflow se lance sur une tâche du backlog ou à faire.");
  }
  if (hasActiveRun) return notLaunchable("Cette tâche a déjà un workflow en cours.");
  return null;
}

/**
 * Workflow lançable : il existe dans l'entreprise (`unknown_workflow`), n'est pas un workflow par
 * défaut, et chaque étape a un agent embauché rangé dans un bureau (`workflow_not_launchable`). `null` :
 * lançable.
 */
export function checkWorkflowLaunchable(
  workflow: Workflow | null,
  agents: readonly Agent[],
  groups: readonly AgentGroup[] = [],
): AgentTaskRefusal | null {
  if (!workflow) return refusal("unknown_workflow", "Ce workflow n'existe pas dans l'entreprise.");
  if (workflow.origin === "builtin") {
    return refusal(
      "workflow_not_launchable",
      "Un workflow par défaut ne se lance pas tel quel : choisissez un workflow de l'entreprise.",
    );
  }
  const broken = stepsToRepair(
    workflow,
    workflowAgentChecker(placed(agents)),
    workflowGroupChecker(groups),
  );
  if (broken.length === 0) return null;
  const titles = broken.map((index) => `« ${workflow.steps[index]?.title ?? index + 1} »`);
  return refusal(
    "workflow_not_launchable",
    `Ce workflow est à réparer : l'agent des étapes ${titles.join(", ")} a été renvoyé, n'a pas de bureau ou reste à choisir, ou leur groupe a été supprimé.`,
  );
}

/** Agents rangés dans un bureau : seuls ceux-là peuvent tenir une étape. */
const placed = (agents: readonly Agent[]): Agent[] =>
  agents.filter((agent) => agent.officeId !== null);

/**
 * Lance un workflow sur une tâche : tâche source (en cours, tentative, agent, profondeur), budget de
 * lancements, tâche cible lançable, puis workflow lançable. `null` : permis.
 */
export function checkAgentWorkflowStart(
  request: AgentWorkflowStartRequest,
  context: {
    readonly source: Task | null;
    /** Exécutions déjà lancées depuis la tâche source, toutes tentatives confondues. */
    readonly startedCount: number;
    readonly target: Task | null;
    /** La cible a-t-elle une exécution de workflow active ? */
    readonly targetRunActive: boolean;
    readonly workflow: Workflow | null;
    readonly agents: readonly Agent[];
    readonly groups?: readonly AgentGroup[];
  },
): AgentTaskRefusal | null {
  const checked = checkAgentSource(context.source, request);
  if (!checked.ok) return checked.error;
  return (
    checkWorkflowStartBudget(context.startedCount) ??
    checkLaunchableTarget(checked.value, context.target, context.targetRunActive) ??
    checkWorkflowLaunchable(context.workflow, context.agents, context.groups)
  );
}

/**
 * Erreur de `StartWorkflowRun` (lancement refusé par le domaine) → refus du protocole : workflow
 * introuvable, workflow ou agent d'étape inutilisable, ou tâche cible qui ne se lance pas.
 */
export function refusalOfStartError(error: OrganisationError): AgentTaskRefusal {
  switch (error.code) {
    case "unknown_reference":
      return refusal("unknown_workflow", fieldMessage(error.field, error.message));
    case "invalid":
      return refusal("workflow_not_launchable", fieldMessage(error.field, error.message));
    case "workflow_not_launchable":
      return refusal("workflow_not_launchable", error.message);
    default:
      return refusal("task_not_launchable", error.message);
  }
}

/** Un workflow du catalogue transmis à la session (`OrganisationWorkflow` du protocole). */
export interface OrganisationWorkflowEntry {
  readonly workflowId: Id;
  readonly name: string;
  readonly description: string;
  readonly stepCount: number;
  /** Agents des étapes encore dans l'équipe transmise, distincts, au plus un par étape (groupe compris). */
  readonly agentIds: Id[];
  /** Au moins une étape à réparer : `start_workflow` serait refusé. */
  readonly needsRepair: boolean;
}

/** Catalogue des workflows et budgets restants (`AgentWorkflowContext` du protocole). */
export interface WorkflowContext {
  readonly catalog: OrganisationWorkflowEntry[];
  readonly truncated: boolean;
  readonly remainingWorkflowCreations: number;
  readonly remainingWorkflowStarts: number;
}

const bounded = (text: string): string => text.slice(0, MAX_ORGANISATION_FIELD_LENGTH);

/**
 * Catalogue des workflows de l'entreprise pour la session (données pour le modèle, pas des
 * consignes) : jamais ceux par défaut, les plus récemment modifiés d'abord, au plus
 * `MAX_ORGANISATION_WORKFLOWS` (`truncated` si l'entreprise en a plus). `agentIds` ne garde que les
 * membres de l'équipe transmise ; « à réparer » : une étape dont l'agent a été renvoyé, est sans bureau
 * ou reste à choisir (`stepsToRepair`). Une étape de groupe n'annonce qu'un membre, le premier pas
 * encore cité : le protocole borne `agentIds` à `stepCount`, et le bridge refuse au-delà toute la
 * commande, donc toutes les tâches de l'entreprise (#459). Les budgets restants ne descendent jamais sous 0.
 */
export function buildWorkflowContext(
  workflows: readonly Workflow[],
  agents: readonly Agent[],
  team: readonly { readonly agentId: Id }[],
  counts: { readonly created: number; readonly started: number },
  groups: readonly AgentGroup[] = [],
): WorkflowContext {
  const inTeam = new Set(team.map((member) => member.agentId));
  const isAgent = workflowAgentChecker(placed(agents));
  const isGroup = workflowGroupChecker(groups);
  const holders = (step: Workflow["steps"][number]): readonly Id[] => {
    const group = groups.find((candidate) => candidate.id === groupOfStep(step));
    return group?.memberIds ?? (step.agentId === null ? [] : [step.agentId]);
  };
  const own = workflows
    .filter((workflow) => workflow.origin === "custom")
    .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
  const catalog = own
    .slice(0, MAX_ORGANISATION_WORKFLOWS)
    .map((workflow): OrganisationWorkflowEntry => ({
      workflowId: workflow.id,
      name: bounded(workflow.name),
      description: workflow.description,
      stepCount: workflow.steps.length,
      agentIds: workflow.steps.reduce<Id[]>((listed, step) => {
        const next = holders(step).find((id) => inTeam.has(id) && !listed.includes(id));
        return next === undefined ? listed : [...listed, next];
      }, []),
      needsRepair: stepsToRepair(workflow, isAgent, isGroup).length > 0,
    }));
  return {
    catalog,
    truncated: own.length > MAX_ORGANISATION_WORKFLOWS,
    remainingWorkflowCreations: remainingWorkflowCreations(counts.created),
    remainingWorkflowStarts: remainingWorkflowStarts(counts.started),
  };
}
