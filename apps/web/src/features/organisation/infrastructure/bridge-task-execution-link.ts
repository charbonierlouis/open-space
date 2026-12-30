import { MAX_EVENT_TEXT_LENGTH, MAX_REPLAYED_FINISHES } from "@open-space/shared/contracts";
import {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  SKILL_LEVELS_PROTOCOL_VERSION,
  DELIVERABLE_ORIGINS,
  MAX_DELIVERABLES_PER_TASK,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION,
  TASK_FAILURE_REASONS,
  type TaskFailureReason,
  type TaskRejectionReason,
  type TaskUsage,
} from "@open-space/shared/domain";
import {
  MAX_DISPATCH_CAPACITY,
  MAX_REPORTED_SESSIONS,
  type ExecutionNotice,
  type FinishedEvent,
  type RunningAttempt,
  type TaskExecutionLink,
} from "../application/task-execution";
import type { TaskAssignment, TaskResumption } from "../domain/dispatch";
import { readStepVerdict } from "../domain/step-verdict";
import { toSessionToolRefs } from "./session-tool-ref";

/** Message du canal : enveloppe seulement, le contenu est revalidé ici (jamais supposé conforme). */
export interface ChannelMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * Forme structurelle du canal vers le bridge (celui du contexte `bridge-connection`) : déclarée ici
 * pour que les contextes restent étanches ; la composition les raccorde.
 */
export interface ChannelLike {
  subscribe(
    listener: (
      signal:
        { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" },
    ) => void,
  ): () => void;
  post(message: ChannelMessage): boolean;
}

/** Sessions retenues dans un snapshot : le plafond de capacité de la répartition (aucune vivante ne manque). */
const MAX_RUNNING_SESSIONS = MAX_DISPATCH_CAPACITY;
const MAX_ID_LENGTH = 200;
/** Entrées d'une liste de livrables examinées au plus (le reste est ignoré, avant tout traitement). */
const MAX_SCANNED_DELIVERABLES = 100;

const FAILURE_REASONS: ReadonlySet<string> = new Set<TaskFailureReason>(TASK_FAILURE_REASONS);
const REJECTION_REASONS: ReadonlySet<string> = new Set<TaskRejectionReason>([
  "agent_busy",
  "task_already_running",
  "capacity_reached",
  "invalid_working_directory",
]);
const USAGE_FIELDS = [
  "inputTokens",
  "outputTokens",
  "cacheReadInputTokens",
  "cacheCreationInputTokens",
  "costUsd",
  "durationMs",
  "numTurns",
] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;

/** Consommation valide (nombres finis positifs ou nuls), sinon `null`. */
function toUsage(value: unknown): TaskUsage | null {
  if (!isObject(value)) return null;
  const usage: Record<string, number> = {};
  for (const field of USAGE_FIELDS) {
    const n = value[field];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    usage[field] = n;
  }
  return usage as unknown as TaskUsage;
}

function toRunning(entry: unknown): RunningAttempt | null {
  if (!isObject(entry)) return null;
  const taskId = id(entry.taskId);
  const agentId = id(entry.agentId);
  const attemptId = id(entry.attemptId);
  return taskId && agentId && attemptId ? { taskId, agentId, attemptId } : null;
}

/** Métadonnées d'un livrable rapporté par le bridge : exactement quatre champs, sinon `null`. */
interface ReportedDeliverable {
  readonly path: string;
  readonly title: string;
  readonly bytes: number;
  readonly origin: (typeof DELIVERABLE_ORIGINS)[number];
}

function toReportedDeliverable(entry: unknown): ReportedDeliverable | null {
  if (!isObject(entry)) return null;
  const { path, title, bytes, origin } = entry;
  if (typeof path !== "string" || typeof title !== "string") return null;
  if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) return null;
  if (!DELIVERABLE_ORIGINS.some((known) => known === origin)) return null;
  // Copie des quatre champs seulement : rien d'autre (a fortiori aucun contenu) n'est relayé. Le
  // serveur revalide chemin, titre et taille : ici on écarte seulement le malformé.
  return { path, title, bytes, origin: origin as ReportedDeliverable["origin"] };
}

function toCompleted(m: Record<string, unknown>): FinishedEvent | null {
  const ref = toRunning(m);
  const usage = toUsage(m.usage);
  if (!ref || !usage || typeof m.result !== "string" || typeof m.truncated !== "boolean") {
    return null;
  }
  const tooLong = m.result.length > MAX_EVENT_TEXT_LENGTH;
  const verdict = readStepVerdict(m.verdict);
  // Des livrables illisibles ne doivent jamais faire perdre la fin de la tâche : on les écarte.
  const deliverables = Array.isArray(m.deliverables)
    ? m.deliverables
        .slice(0, MAX_SCANNED_DELIVERABLES)
        .map(toReportedDeliverable)
        .filter((entry): entry is ReportedDeliverable => entry !== null)
        .slice(0, MAX_DELIVERABLES_PER_TASK)
    : null;
  return {
    type: "completed",
    ...ref,
    result: tooLong ? m.result.slice(0, MAX_EVENT_TEXT_LENGTH) : m.result,
    resultTruncated: m.truncated || tooLong,
    usage,
    ...(verdict && { verdict }),
    ...(deliverables && { deliverables }),
  };
}

function toFailed(m: Record<string, unknown>): FinishedEvent | null {
  const ref = toRunning(m);
  if (!ref || typeof m.message !== "string") return null;
  if (typeof m.reason !== "string" || !FAILURE_REASONS.has(m.reason)) return null;
  return {
    type: "failed",
    ...ref,
    reason: m.reason as TaskFailureReason,
    message: m.message.slice(0, MAX_EVENT_TEXT_LENGTH),
    // Une consommation illisible ne doit pas faire perdre la fin de la tâche.
    usage: toUsage(m.usage),
  };
}

/** Question de l'agent (#326) : texte seulement ; ses règles (vide, longueur) sont au serveur. */
function toQuestion(m: Record<string, unknown>): FinishedEvent | null {
  const ref = toRunning(m);
  return ref && typeof m.question === "string"
    ? { type: "question", ...ref, question: m.question }
    : null;
}

function toFinished(entry: unknown): FinishedEvent | null {
  if (!isObject(entry)) return null;
  if (entry.type === "task.completed") return toCompleted(entry);
  if (entry.type === "task.failed") return toFailed(entry);
  if (entry.type === "task.question") return toQuestion(entry);
  return null;
}

function toSnapshot(m: ChannelMessage): ExecutionNotice | null {
  const capacity = m.capacity;
  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1) return null;
  if (!Array.isArray(m.running) || !Array.isArray(m.finished)) return null;
  const running = m.running
    .slice(0, MAX_RUNNING_SESSIONS)
    .map(toRunning)
    .filter((entry): entry is RunningAttempt => entry !== null);
  // Le bridge envoie de la plus ancienne à la plus récente : on garde les plus récentes.
  const finished = m.finished
    .slice(-MAX_REPLAYED_FINISHES)
    .map(toFinished)
    .filter((entry): entry is FinishedEvent => entry !== null);
  // Tâches en pause (#423) : absent avec un bridge plus ancien, ou sans pause.
  const paused = (Array.isArray(m.paused) ? m.paused : [])
    .slice(0, MAX_REPORTED_SESSIONS)
    .map(toRunning)
    .filter((entry): entry is RunningAttempt => entry !== null);
  return {
    type: "snapshot",
    capacity,
    running,
    ...(paused.length > 0 ? { paused } : {}),
    finished,
  };
}

/** Message du bridge (DTO) → notice d'exécution ; `null` si invalide ou sans rapport avec les tâches. */
export function toExecutionNotice(m: ChannelMessage): ExecutionNotice | null {
  switch (m.type) {
    case "task.started": {
      const ref = toRunning(m);
      return ref ? { type: "started", ...ref } : null;
    }
    case "task.paused": {
      const ref = toRunning(m);
      return ref ? { type: "paused", ...ref } : null;
    }
    case "task.control_rejected": {
      const taskId = id(m.taskId);
      const attemptId = id(m.attemptId);
      // « not_paused » : la tâche travaille, il n'y a pas de pause à rétablir.
      return m.command === "resume" && m.reason !== "not_paused" && taskId && attemptId
        ? { type: "resume_refused", taskId, attemptId }
        : null;
    }
    case "task.completed":
      return toCompleted(m);
    case "task.failed":
      return toFailed(m);
    case "task.question":
      return toQuestion(m);
    case "task.rejected": {
      const ref = toRunning(m);
      if (!ref || typeof m.message !== "string") return null;
      if (typeof m.reason !== "string" || !REJECTION_REASONS.has(m.reason)) return null;
      return {
        type: "rejected",
        ...ref,
        reason: m.reason as TaskRejectionReason,
        message: m.message.slice(0, MAX_EVENT_TEXT_LENGTH),
      };
    }
    case "bridge.snapshot":
      return toSnapshot(m);
    default:
      return null;
  }
}

/** Tentatives auxquelles une notice répond : leur envoi n'attend plus de refus. */
function answeredAttempts(
  notice: ExecutionNotice,
): readonly Pick<RunningAttempt, "taskId" | "attemptId">[] {
  if (notice.type === "snapshot") {
    return [...notice.running, ...(notice.paused ?? []), ...notice.finished];
  }
  return notice.type === "unlinked" ? [] : [notice];
}

/** Couche anti-corruption : l'exécution des tâches, vue à travers le canal vers le bridge. */
export class BridgeTaskExecutionLink implements TaskExecutionLink {
  /**
   * Envois sans réponse, par tâche. `error` ne porte ni `attemptId` ni `agentId` : seul l'envoi
   * retenu ici permet de le rattacher à une tentative.
   */
  private readonly awaitingAnswer = new Map<string, RunningAttempt>();

  /**
   * `negotiatedVersion` : version du protocole négociée avec le bridge connecté (`null` hors
   * connexion), lue à chaque lancement. Elle décide d'envoyer ou non `requestableTools` (v18).
   */
  constructor(
    private readonly channel: ChannelLike,
    private readonly negotiatedVersion: () => number | null = () => null,
  ) {}

  subscribe(listener: (notice: ExecutionNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") {
        this.awaitingAnswer.clear();
        return listener({ type: "unlinked" });
      }
      const notice =
        signal.message.type === "error"
          ? this.toRefusal(signal.message)
          : toExecutionNotice(signal.message);
      if (!notice) return;
      this.forget(notice);
      listener(
        notice.type === "snapshot" && signal.replayed ? { ...notice, replayed: true } : notice,
      );
    });
  }

  /**
   * Envoie `task.assign`, champ par champ (un spread de l'affectation ferait fuiter tout futur
   * champ). Les outils effectifs de l'agent (#117) partent comme références du protocole, sans
   * secret ; sans outil (le CEO, un agent sans accès), le champ est absent.
   */
  launch(assignment: TaskAssignment): boolean {
    const { taskId, attemptId, agent, prompt, stepKind } = assignment;
    const sent = this.channel.post({
      type: "task.assign",
      ...this.sessionFields(assignment),
      prompt,
      ...(stepKind !== undefined && { stepKind }),
    });
    if (sent) this.awaitingAnswer.set(taskId, { taskId, agentId: agent.id, attemptId });
    return sent;
  }

  /** Envoie `task.resume` (#423) : la configuration actuelle de l'agent, comme à l'affectation. */
  resume(resumption: TaskResumption): boolean {
    return this.channel.post({ type: "task.resume", ...this.sessionFields(resumption) });
  }

  /** Champs communs à `task.assign` et `task.resume`, selon la version négociée. */
  private sessionFields(session: TaskResumption): Record<string, unknown> {
    const { taskId, attemptId, agent, workingDirectory, tools, organisation } = session;
    const refs = toSessionToolRefs(tools);
    // Un bridge plus ancien refuserait le champ inconnu : l'assignation part sans (le site refuse
    // lui-même les outils interdits). Une restriction n'est jamais retirée pour un bridge v18.
    const version = this.negotiatedVersion();
    const sendsRequestable = version !== null && version >= REQUESTABLE_TOOLS_PROTOCOL_VERSION;
    // Les niveaux par skill (#209) sont un ajout de la v22 : un bridge plus ancien refuserait le champ.
    const sendsSkillLevels = version !== null && version >= SKILL_LEVELS_PROTOCOL_VERSION;
    // Le contexte d'organisation (#212) est un ajout de la v23 : un bridge plus ancien refuserait le champ.
    const sendsOrganisation = version !== null && version >= AGENT_ACTIONS_PROTOCOL_VERSION;
    // Le catalogue des workflows (#213) est un ajout de la v24 : un bridge v23 refuserait le champ.
    const sendsWorkflows = version !== null && version >= AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION;
    return {
      taskId,
      attemptId,
      agent: {
        id: agent.id,
        name: agent.name,
        systemPrompt: agent.systemPrompt,
        allowedTools: [...agent.allowedTools],
        ...(sendsRequestable &&
          agent.requestableTools !== undefined && {
            requestableTools: [...agent.requestableTools],
          }),
        ...(sendsSkillLevels && { skillLevels: { ...agent.skillLevels } }),
        toolApproval: agent.toolApproval,
        model: agent.model,
      },
      workingDirectory,
      ...(refs.length > 0 && { tools: refs }),
      ...(sendsOrganisation &&
        organisation !== undefined && {
          organisation: {
            offices: organisation.offices.map((office) => ({ ...office })),
            team: organisation.team.map((member) => ({ ...member })),
            sourceDepth: organisation.sourceDepth,
            remainingTaskCreations: organisation.remainingTaskCreations,
            ...(sendsWorkflows &&
              organisation.workflows !== undefined && {
                workflows: {
                  catalog: organisation.workflows.catalog.map((workflow) => ({
                    workflowId: workflow.workflowId,
                    name: workflow.name,
                    description: workflow.description,
                    stepCount: workflow.stepCount,
                    agentIds: [...workflow.agentIds],
                    needsRepair: workflow.needsRepair,
                  })),
                  truncated: organisation.workflows.truncated,
                  remainingWorkflowCreations: organisation.workflows.remainingWorkflowCreations,
                  remainingWorkflowStarts: organisation.workflows.remainingWorkflowStarts,
                },
              }),
          },
        }),
    };
  }

  /**
   * `error` du bridge → refus de la commande envoyée. Avec un `requestId`, il répond à une autre
   * demande : il est ignoré, comme celui d'une tâche qui n'attend rien.
   */
  private toRefusal(m: ChannelMessage): ExecutionNotice | null {
    const taskId = id(m.taskId);
    if (!taskId || m.requestId !== undefined || typeof m.message !== "string") return null;
    const sent = this.awaitingAnswer.get(taskId);
    if (!sent) return null;
    return {
      type: "rejected",
      ...sent,
      reason: "invalid_command",
      message: m.message.slice(0, MAX_EVENT_TEXT_LENGTH),
    };
  }

  /** Oublie les envois auxquels la notice répond (jamais sur la fin d'une ancienne tentative). */
  private forget(notice: ExecutionNotice): void {
    for (const { taskId, attemptId } of answeredAttempts(notice)) {
      if (this.awaitingAnswer.get(taskId)?.attemptId === attemptId) {
        this.awaitingAnswer.delete(taskId);
      }
    }
  }
}
