import {
  MAX_CEO_CHAT_HISTORY_MESSAGES,
  MAX_CEO_CHAT_OFFICES,
  MAX_CEO_CHAT_ROUTINES,
  MAX_CEO_CHAT_SUMMARY_LENGTH,
  MAX_CEO_CHAT_TASKS,
  MAX_CEO_CHAT_TURN_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  CEO_CHAT_TIME_ZONE_PATTERN,
  type CeoChatFailureReason,
  type CeoProposalOutcome,
  type Id,
  type TaskStatus,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { CeoTeamMember } from "./ceo-team";
import type { ConversationMessage, MessageAuthor } from "./conversation";
import type { Office } from "./office";
import type { Routine } from "./routine";
import { summarizeSchedule } from "./routine-summary";
import { isBlockingFailure, type TaskView } from "./task";

// Requête `ceo.message` composée par le navigateur (#126) : le bridge est sans état et n'a pas accès au
// serveur, il ne connaît de l'entreprise que ce que cette requête contient. Les formes ci-dessous
// reprennent celles du protocole (`CeoChatTurn`, `CeoChatContext`…) ; le domaine n'importe pas les
// contrats, `protocol-limits.test.ts` vérifie à la compilation qu'elles sont identiques.

/** Rappel d'une proposition passée dans l'historique (le CEO ne la reproposera pas). */
export interface ChatProposalTrace {
  title: string;
  agentId: Id;
  outcome: CeoProposalOutcome;
}

/** Un message de l'historique envoyé au CEO. */
export interface ChatTurn {
  author: MessageAuthor;
  text: string;
  proposal?: ChatProposalTrace;
}

export interface ChatOffice {
  officeId: Id;
  name: string;
  project: string;
}

/** Une tâche réduite à ses métadonnées : jamais sa description ni son résultat. */
export interface ChatTask {
  taskId: Id;
  title: string;
  status: TaskStatus;
  officeId: Id;
  agentId: Id | null;
  failed: boolean;
}

export interface ChatRoutine {
  routineId: Id;
  title: string;
  active: boolean;
  officeId: Id;
  assigneeName: string;
  scheduleLabel: string;
  nextRunAt: number | null;
}

/** Données de l'entreprise lues par les outils internes du CEO (seule source de ses réponses). */
export interface ChatContext {
  now: number;
  timeZone: string;
  offices: ChatOffice[];
  team: CeoTeamMember[];
  tasks: ChatTask[];
  tasksTruncated: boolean;
  routines: ChatRoutine[];
  routinesTruncated: boolean;
}

/** `ceo.message` sans son `type`. */
export interface ChatRequest {
  requestId: string;
  message: string;
  history: ChatTurn[];
  summary: string;
  context: ChatContext;
  /** Modèle du CEO (#125) ; vide : modèle par défaut du compte. */
  model: string;
}

/** Bornes du protocole reprises ici (`protocol-limits.test.ts` les compare aux contrats). */
export const MAX_CEO_CHAT_COMMAND_BYTES = 768 * 1024;
export const MAX_CHAT_TITLE_LENGTH = 200;
export const MAX_CHAT_FIELD_LENGTH = 255;

const FALLBACK_TIME_ZONE = "UTC";
const RETIRED_AGENT = "Agent retiré";
const WORKFLOW_ASSIGNEE = "Workflow";
const CEO_ASSIGNEE = "CEO";

/** Les `MAX_CEO_CHAT_HISTORY_MESSAGES` derniers messages, du plus ancien au plus récent, en forme de protocole. */
export function toHistory(messages: readonly ConversationMessage[]): ChatTurn[] {
  return messages.slice(-MAX_CEO_CHAT_HISTORY_MESSAGES).map((message) => ({
    author: message.author,
    text: message.content.slice(0, MAX_CEO_CHAT_TURN_LENGTH),
    ...(message.proposal && {
      proposal: {
        title: message.proposal.task.title.slice(0, MAX_CEO_PROPOSAL_TITLE_LENGTH),
        agentId: message.proposal.task.agentId,
        outcome: message.proposal.decision.status,
      },
    }),
  }));
}

export interface ChatContextInput {
  readonly now: number;
  readonly timeZone: string;
  readonly offices: readonly Pick<Office, "id" | "name" | "workingDirectory">[];
  readonly team: readonly CeoTeamMember[];
  /** Pour nommer le destinataire d'une routine. */
  readonly agents: readonly Pick<Agent, "id" | "name">[];
  readonly tasks: readonly TaskView[];
  readonly routines: readonly Routine[];
}

const field = (text: string): string => text.slice(0, MAX_CHAT_FIELD_LENGTH);
const title = (text: string): string => text.slice(0, MAX_CHAT_TITLE_LENGTH);

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/**
 * Les données de l'entreprise que le CEO peut lire : bureaux, équipe (dont le bureau est connu), tâches
 * (non terminées d'abord, puis les plus récemment modifiées), routines. Chaque liste est plafonnée au
 * protocole et signale la coupe ; aucune consigne, description ni résultat n'en fait partie.
 */
export function buildChatContext(input: ChatContextInput): ChatContext {
  const offices = uniqueBy(input.offices, (office) => office.id)
    .slice(0, MAX_CEO_CHAT_OFFICES)
    .map((office) => ({
      officeId: office.id,
      name: field(office.name),
      project: field(office.workingDirectory),
    }));
  const known = new Set(offices.map((office) => office.officeId));
  const team = uniqueBy(input.team, (member) => member.agentId)
    .filter((member) => known.has(member.officeId))
    .map((member) => ({
      ...member,
      name: field(member.name),
      role: field(member.role),
      officeName: field(member.officeName),
      project: field(member.project),
    }));

  const ordered = uniqueBy(input.tasks, (task) => task.id).sort(
    (a, b) =>
      Number(a.status === "done") - Number(b.status === "done") || b.updatedAt - a.updatedAt,
  );
  const tasks = ordered.slice(0, MAX_CEO_CHAT_TASKS).map((task) => ({
    taskId: task.id,
    title: title(task.title),
    status: task.status,
    officeId: task.officeId,
    agentId: task.agentId,
    failed: task.failure !== null && isBlockingFailure(task.failure),
  }));

  const names = new Map(input.agents.map((agent) => [agent.id, agent.name]));
  const assignee = (routine: Routine): string => {
    switch (routine.assignee.kind) {
      case "ceo":
        return CEO_ASSIGNEE;
      case "workflow":
        return WORKFLOW_ASSIGNEE;
      case "agent":
        return field(names.get(routine.assignee.agentId) ?? RETIRED_AGENT);
    }
  };
  const uniqueRoutines = uniqueBy(input.routines, (routine) => routine.id);
  const routines = uniqueRoutines.slice(0, MAX_CEO_CHAT_ROUTINES).map((routine) => ({
    routineId: routine.id,
    title: title(routine.title),
    active: routine.status === "active",
    officeId: routine.officeId,
    assigneeName: assignee(routine),
    scheduleLabel: field(summarizeSchedule(routine.schedule, routine.timeZone)),
    nextRunAt: routine.status === "active" ? routine.nextDueAt : null,
  }));

  return {
    now: input.now,
    timeZone: CEO_CHAT_TIME_ZONE_PATTERN.test(input.timeZone) ? input.timeZone : FALLBACK_TIME_ZONE,
    offices,
    team,
    tasks,
    tasksTruncated: ordered.length > tasks.length,
    routines,
    routinesTruncated: uniqueRoutines.length > routines.length,
  };
}

/** Taille de la commande `ceo.message` en octets UTF-8, telle que le bridge la mesure. */
export const chatCommandBytes = (request: ChatRequest): number =>
  new TextEncoder().encode(JSON.stringify({ type: "ceo.message", ...request })).length;

/**
 * Fait tenir la commande sous `maxBytes` (au-delà, le bridge fermerait la connexion) : retire d'abord
 * les plus anciens messages de l'historique, puis les tâches terminées les plus anciennes (avec
 * `tasksTruncated`). Une tâche non terminée n'est jamais retirée.
 */
export function fitToCommandBudget(
  request: ChatRequest,
  maxBytes: number = MAX_CEO_CHAT_COMMAND_BYTES,
): ChatRequest {
  let current = request;
  while (chatCommandBytes(current) > maxBytes && current.history.length > 0) {
    current = { ...current, history: current.history.slice(1) };
  }
  if (chatCommandBytes(current) <= maxBytes) return current;
  const tasks = [...current.context.tasks];
  let truncated = current.context.tasksTruncated;
  while (
    chatCommandBytes({
      ...current,
      context: { ...current.context, tasks, tasksTruncated: truncated },
    }) > maxBytes
  ) {
    const oldestDone = tasks.findLastIndex((task) => task.status === "done");
    if (oldestDone === -1) break;
    tasks.splice(oldestDone, 1);
    truncated = true;
  }
  return { ...current, context: { ...current.context, tasks, tasksTruncated: truncated } };
}

export interface ComposeChatRequestInput {
  readonly requestId: string;
  /** Le message de l'utilisateur à envoyer : le reste de la fenêtre qui le précède est l'historique. */
  readonly messageId: Id;
  readonly window: {
    readonly summary: string | null;
    readonly messages: readonly ConversationMessage[];
  };
  readonly context: ChatContext;
  readonly model: string;
}

/**
 * La requête `ceo.message` : le message, l'historique qui le précède (fenêtre du serveur), le résumé des
 * plus anciens, le contexte et le modèle. `null` si le message n'est pas dans la fenêtre.
 */
export function composeChatRequest(input: ComposeChatRequestInput): ChatRequest | null {
  const target = input.window.messages.find((message) => message.id === input.messageId);
  if (!target) return null;
  return fitToCommandBudget({
    requestId: input.requestId,
    message: target.content,
    history: toHistory(input.window.messages.filter((message) => message.seq < target.seq)),
    summary: (input.window.summary ?? "").slice(0, MAX_CEO_CHAT_SUMMARY_LENGTH),
    context: input.context,
    model: input.model,
  });
}

/** Message affichable pour chaque raison d'échec ; on peut toujours renvoyer le message. */
export function describeChatFailure(reason: CeoChatFailureReason): {
  message: string;
  canRetry: boolean;
} {
  switch (reason) {
    case "invalid_request":
      return {
        message: "Le CEO n'a pas pu lire votre demande. Renvoyez votre message.",
        canRetry: true,
      };
    case "ceo_busy":
      return {
        message: "Le CEO est déjà en train de répondre. Réessayez dans un instant.",
        canRetry: true,
      };
    case "timeout":
      return { message: "Le CEO a mis trop de temps à répondre.", canRetry: true };
    case "usage_limit":
      return {
        message: "La limite d'utilisation de Claude est atteinte. Réessayez plus tard.",
        canRetry: true,
      };
    case "execution_error":
      return { message: "Le CEO n'a pas pu répondre. Renvoyez votre message.", canRetry: true };
    case "cancelled":
      return { message: "Réponse arrêtée. Vous pouvez renvoyer votre message.", canRetry: true };
  }
}
