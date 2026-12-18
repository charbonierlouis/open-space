import {
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_DELEGATION_DEPTH,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_OFFICES,
  MAX_ORGANISATION_TEAM,
  MAX_TASKS_CREATED_PER_TASK,
  MAX_TASK_TITLE_LENGTH,
  canCreateAgentTasks,
  type AgentActionRefusalCode,
  type AgentTaskCreation,
  type Id,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { WorkflowContext } from "./agent-workflow-actions";
import { isCeoAgent, isCeoOffice } from "./ceo";
import type { Creation } from "./entity";
import { err, ok, type Result } from "./result";
import type { Office } from "./office";
import { createTask, type Task } from "./task";

// Règles de la création d'une tâche par un agent (#212, protocole v23) : un agent embauché crée
// directement une tâche pendant sa tâche en cours (« tâche source »). Le serveur fait foi : il
// revérifie tout ce que le bridge et l'onglet ont déjà contrôlé. Fonctions pures.

/** Demande relayée par l'onglet (`agent.action`) : qui, pour quelle tâche source et tentative, quoi. */
export interface AgentTaskRequest {
  /** Clé d'idempotence : une demande, une tâche, même relayée par plusieurs onglets. */
  readonly requestId: string;
  /** Tâche source. */
  readonly taskId: Id;
  /** Tentative de la tâche source qui demande. */
  readonly attemptId: Id;
  /** Agent qui demande (agent de la tâche source). */
  readonly agentId: Id;
  readonly action: AgentTaskCreation;
}

/** Refus décidé par la règle métier : code du noyau partagé et message en français. */
export interface AgentTaskRefusal {
  readonly code: AgentActionRefusalCode;
  readonly message: string;
}

/** Ce que la règle doit savoir, lu sous le verrou de la tâche source. */
export interface AgentTaskContext {
  /** Tâche source (`null` : introuvable). */
  readonly source: Task | null;
  /** Tâches déjà créées depuis la tâche source, toutes tentatives confondues. */
  readonly createdCount: number;
  /** Agent cible demandé (`null` : absent de l'entreprise ou aucun demandé). */
  readonly agent: Agent | null;
  /** Bureaux de l'entreprise. */
  readonly offices: readonly Office[];
}

const refuse = (code: AgentActionRefusalCode, message: string): Result<never, AgentTaskRefusal> =>
  err({ code, message });

/**
 * Caractères de contrôle (C0, DEL, C1, dont tabulation et retours à la ligne), de direction
 * bidirectionnelle, invisibles et séparateurs de ligne : mêmes que ceux que le bridge neutralise
 * (`neutralizeControlCharacters`). Le bridge les remplace ; le serveur, qui fait foi, refuse ceux
 * qui lui parviennent quand même (jamais de troncature ni de réécriture).
 */
export const CONTROL_OR_BIDI =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;
/** Idem pour une description multiligne : seul `\n` est permis. */
export const CONTROL_OR_BIDI_EXCEPT_NEWLINE =
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;

/** Profondeur de délégation d'une tâche : 0 si elle n'a pas été créée par un agent. */
export const taskDepth = (task: Pick<Task, "createdByAgent">): number =>
  task.createdByAgent?.depth ?? 0;

/**
 * Tâche source d'une action d'un agent : en cours, sous la tentative et chez l'agent qui demande, et
 * pas à la profondeur de délégation maximale (communs à toutes les actions : tâche, workflow,
 * lancement). Rend la tâche source quand tout est en règle. Source introuvable : une autre
 * entreprise (autre compte connecté au même bridge) a pu relayer la demande ; non définitif
 * (`unavailable`), le bridge attend l'onglet légitime.
 */
export function checkAgentSource(
  source: Task | null,
  request: { readonly attemptId: Id; readonly agentId: Id },
): Result<Task, AgentTaskRefusal> {
  if (!source) {
    return refuse("unavailable", "La tâche en cours est introuvable pour cette entreprise.");
  }
  if (
    source.status !== "in_progress" ||
    source.attempt?.id !== request.attemptId ||
    source.agentId !== request.agentId
  ) {
    return refuse("source_inactive", "La tâche en cours n'est plus celle qui a fait la demande.");
  }
  if (taskDepth(source) >= MAX_DELEGATION_DEPTH) {
    return refuse(
      "depth_exceeded",
      `Une tâche créée par un agent ne peut pas en créer à son tour au-delà de ${MAX_DELEGATION_DEPTH} niveaux.`,
    );
  }
  return ok(source);
}

/** Créations encore permises depuis une tâche source qui en compte déjà `createdCount`. */
export const remainingTaskCreations = (createdCount: number): number =>
  Math.max(0, MAX_TASKS_CREATED_PER_TASK - createdCount);

/**
 * Crée la tâche demandée par un agent, ou refuse avec un code du noyau partagé. Ordre : tâche source
 * (en cours, tentative et agent), profondeur, budget, puis la demande elle-même (texte, cible).
 * Avec un agent cible : « À faire » dans son bureau (le CEO est exclu) ; sans agent : backlog du
 * bureau demandé, sinon de celui de la tâche source.
 */
export function createAgentTask(
  { id, now }: Creation,
  request: AgentTaskRequest,
  { source: candidate, createdCount, agent, offices }: AgentTaskContext,
): Result<Task, AgentTaskRefusal> {
  const checked = checkAgentSource(candidate, request);
  if (!checked.ok) return checked;
  const source = checked.value;
  const sourceDepth = taskDepth(source);
  if (createdCount >= MAX_TASKS_CREATED_PER_TASK) {
    return refuse(
      "budget_exhausted",
      `Au plus ${MAX_TASKS_CREATED_PER_TASK} tâches peuvent être créées depuis une même tâche.`,
    );
  }

  const { action } = request;
  const title = action.title.trim();
  if (title.length < 1 || title.length > MAX_TASK_TITLE_LENGTH || CONTROL_OR_BIDI.test(title)) {
    return refuse(
      "invalid_action",
      `Le titre doit tenir sur une ligne de 1 à ${MAX_TASK_TITLE_LENGTH} caractères, sans caractère de contrôle.`,
    );
  }
  const description = action.description ?? "";
  if (CONTROL_OR_BIDI_EXCEPT_NEWLINE.test(description)) {
    return refuse("invalid_action", "La description contient un caractère de contrôle.");
  }
  if (description.length > MAX_AGENT_TASK_DESCRIPTION_LENGTH) {
    return refuse(
      "invalid_action",
      `La description ne doit pas dépasser ${MAX_AGENT_TASK_DESCRIPTION_LENGTH} caractères.`,
    );
  }

  if (
    action.workflowId !== undefined &&
    (action.agentId !== undefined || action.officeId !== undefined)
  ) {
    return refuse(
      "invalid_action",
      "Avec un workflow, l'agent et le bureau sont ceux de la première étape : n'indiquez ni agent ni bureau.",
    );
  }

  let target: Agent | null = null;
  let officeId: Id;
  if (action.agentId !== undefined) {
    if (!agent || agent.id !== action.agentId || isCeoAgent(agent) || agent.officeId === null) {
      return refuse("unknown_agent", "L'agent choisi n'existe pas dans l'équipe.");
    }
    if (action.officeId !== undefined && action.officeId !== agent.officeId) {
      return refuse("invalid_action", "Le bureau indiqué n'est pas celui de l'agent choisi.");
    }
    target = agent;
    officeId = agent.officeId;
  } else {
    officeId = action.officeId ?? source.officeId;
  }
  const office = offices.find((candidate) => candidate.id === officeId);
  if (!office || isCeoOffice(office)) {
    return refuse("unknown_office", "Le bureau choisi n'existe pas.");
  }

  const created = createTask({ id, now }, { title, description, officeId }, target);
  if (!created.ok) return refuse("invalid_action", created.error.message);
  return ok({
    ...created.value,
    createdByAgent: {
      agentId: request.agentId,
      sourceTaskId: source.id,
      depth: sourceDepth + 1,
      requestId: request.requestId,
    },
  });
}

/**
 * Contexte d'organisation transmis à la session (`task.assign.organisation`). Même forme que
 * `AgentOrganisationContext` du protocole : l'interface HTTP le vérifie à la compilation, le domaine
 * n'importe pas les contrats.
 */
export interface OrganisationContext {
  readonly offices: { readonly officeId: Id; readonly name: string }[];
  readonly team: {
    readonly agentId: Id;
    readonly name: string;
    readonly role: string;
    readonly officeId: Id;
  }[];
  readonly sourceDepth: number;
  readonly remainingTaskCreations: number;
  /** Catalogue des workflows et budgets (#213) ; le lien ne l'envoie qu'à un bridge v24+. */
  readonly workflows?: WorkflowContext;
}

const bounded = (text: string): string => text.slice(0, MAX_ORGANISATION_FIELD_LENGTH);

/**
 * Contexte d'organisation d'une tâche que la répartition envoie : l'équipe (sans le CEO ni les
 * agents sans bureau), les bureaux (sans celui du CEO), la profondeur de la tâche et le budget
 * restant. `null` quand la tâche ne peut pas créer de tâche (profondeur maximale, budget épuisé) :
 * le site n'envoie alors aucun contexte, donc aucun outil. Textes et tailles aux bornes du protocole.
 */
export function buildOrganisationContext(
  source: Pick<Task, "createdByAgent">,
  createdCount: number,
  agents: readonly Agent[],
  offices: readonly Office[],
): OrganisationContext | null {
  const sourceDepth = taskDepth(source);
  const remaining = remainingTaskCreations(createdCount);
  if (!canCreateAgentTasks(sourceDepth, remaining)) return null;
  const listed = offices
    .filter((office) => !isCeoOffice(office))
    .slice(0, MAX_ORGANISATION_OFFICES)
    .map((office) => ({ officeId: office.id, name: bounded(office.name) }));
  const listedIds = new Set(listed.map((office) => office.officeId));
  const team = agents
    .flatMap((agent) =>
      !isCeoAgent(agent) && agent.officeId !== null && listedIds.has(agent.officeId)
        ? [
            {
              agentId: agent.id,
              name: bounded(agent.name),
              role: bounded(agent.role),
              officeId: agent.officeId,
            },
          ]
        : [],
    )
    .slice(0, MAX_ORGANISATION_TEAM);
  return { offices: listed, team, sourceDepth, remainingTaskCreations: remaining };
}
