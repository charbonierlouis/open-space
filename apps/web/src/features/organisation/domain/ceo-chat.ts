import {
  MAX_CEO_CHAT_HISTORY_MESSAGES,
  MAX_CEO_CHAT_OFFICES,
  MAX_CEO_CHAT_RECRUITABLE_PROFILES,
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
import { isCeoOffice } from "./ceo";
import type { CeoTeamMember } from "./ceo-team";
import type { ConversationMessage, MessageAuthor } from "./conversation";
import { RECRUITMENT_CATALOGUE } from "./recruitment-catalogue";
import { proposalSummary, recruitmentRecall, type MessageProposal } from "./task-proposal";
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
  /** `"routine"` pour une routine, absent pour une tâche (forme d'avant #223). */
  kind?: "routine";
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
  /** Places et effectif ; absents pour le bureau du CEO, où l'on n'embauche pas. */
  seats?: number;
  headcount?: number;
}

/** Profil du catalogue intégré que le CEO peut proposer de recruter (#302). */
export interface ChatRecruitableProfile {
  profileId: string;
  role: string;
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
  /** Profils pas encore embauchés ; le lien ne les envoie qu'à un bridge v31 ou plus. */
  recruitableProfiles?: ChatRecruitableProfile[];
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
export const MAX_CHAT_TITLE_LENGTH = 200;
export const MAX_CHAT_FIELD_LENGTH = 255;

const FALLBACK_TIME_ZONE = "UTC";
const RETIRED_AGENT = "Agent retiré";
const WORKFLOW_ASSIGNEE = "Workflow";
const CEO_ASSIGNEE = "CEO";

function toTrace(proposal: Exclude<MessageProposal, { recruitment: unknown }>): ChatProposalTrace {
  const { kind, title, agentId } = proposalSummary(proposal);
  return {
    title: title.slice(0, MAX_CEO_PROPOSAL_TITLE_LENGTH),
    agentId,
    outcome: proposal.decision.status,
    ...(kind === "routine" && { kind }),
  };
}

/** Les `MAX_CEO_CHAT_HISTORY_MESSAGES` derniers messages, du plus ancien au plus récent, en forme de protocole. */
export function toHistory(messages: readonly ConversationMessage[]): ChatTurn[] {
  return messages.slice(-MAX_CEO_CHAT_HISTORY_MESSAGES).map(({ author, content, proposal }) => {
    if (proposal && "recruitment" in proposal) {
      const recall = recruitmentRecall(proposal);
      const text = content.slice(0, MAX_CEO_CHAT_TURN_LENGTH - recall.length - 1);
      return { author, text: text === "" ? recall : `${text}\n${recall}` };
    }
    return {
      author,
      text: content.slice(0, MAX_CEO_CHAT_TURN_LENGTH),
      ...(proposal && { proposal: toTrace(proposal) }),
    };
  });
}

export interface ChatContextInput {
  readonly now: number;
  readonly timeZone: string;
  readonly offices: readonly Pick<Office, "id" | "name" | "workingDirectory" | "kind" | "seats">[];
  readonly team: readonly CeoTeamMember[];
  /** Tous les agents : destinataire d'une routine, effectif des bureaux, profils déjà embauchés. */
  readonly agents: readonly Pick<Agent, "id" | "name" | "officeId" | "profileId">[];
  readonly tasks: readonly TaskView[];
  readonly routines: readonly Routine[];
  /** La liste des tâches lue en amont était déjà tronquée (plafond de pages) : le CEO doit le savoir. */
  readonly tasksTruncated?: boolean;
  /** Routines illisibles ou tronquées en amont : jamais « aucune routine ». */
  readonly routinesTruncated?: boolean;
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
      ...(!isCeoOffice(office) && {
        seats: office.seats,
        headcount: input.agents.filter((agent) => agent.officeId === office.id).length,
      }),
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

  const hired = new Set(input.agents.map((agent) => agent.profileId));
  const recruitableProfiles = RECRUITMENT_CATALOGUE.filter((profile) => !hired.has(profile.id))
    .slice(0, MAX_CEO_CHAT_RECRUITABLE_PROFILES)
    .map((profile) => ({ profileId: profile.id, role: field(profile.jobTitle) }));

  return {
    now: input.now,
    timeZone: CEO_CHAT_TIME_ZONE_PATTERN.test(input.timeZone) ? input.timeZone : FALLBACK_TIME_ZONE,
    offices,
    team,
    tasks,
    tasksTruncated: input.tasksTruncated === true || ordered.length > tasks.length,
    routines,
    routinesTruncated: input.routinesTruncated === true || uniqueRoutines.length > routines.length,
    recruitableProfiles,
  };
}

/**
 * Fait tenir la requête dans la commande (au-delà, le bridge fermerait la connexion). Le domaine ne
 * connaît que l'ordre de retrait ; `fits` (la mesure en octets du transport) est fourni par le lien :
 * on retire d'abord les plus anciens messages de l'historique, puis les tâches terminées les plus
 * anciennes (avec `tasksTruncated`). Une tâche non terminée n'est jamais retirée.
 */
export function fitToCommandBudget(
  request: ChatRequest,
  fits: (request: ChatRequest) => boolean,
): ChatRequest {
  let current = request;
  while (!fits(current) && current.history.length > 0) {
    current = { ...current, history: current.history.slice(1) };
  }
  if (fits(current)) return current;
  const tasks = [...current.context.tasks];
  let truncated = current.context.tasksTruncated;
  const withTasks = (): ChatRequest => ({
    ...current,
    context: { ...current.context, tasks, tasksTruncated: truncated },
  });
  while (!fits(withTasks())) {
    const oldestDone = tasks.findLastIndex((task) => task.status === "done");
    if (oldestDone === -1) break;
    tasks.splice(oldestDone, 1);
    truncated = true;
  }
  return withTasks();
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
  /** La requête tient-elle dans la commande du transport ? (mesure fournie par le lien) */
  readonly fits: (request: ChatRequest) => boolean;
}

/**
 * La requête `ceo.message` : le message, l'historique qui le précède (fenêtre du serveur), le résumé des
 * plus anciens, le contexte et le modèle, réduite pour tenir dans la commande. `null` si le message n'est
 * pas dans la fenêtre.
 */
export function composeChatRequest(input: ComposeChatRequestInput): ChatRequest | null {
  const target = input.window.messages.find((message) => message.id === input.messageId);
  if (!target) return null;
  return fitToCommandBudget(
    {
      requestId: input.requestId,
      message: target.content,
      history: toHistory(input.window.messages.filter((message) => message.seq < target.seq)),
      summary: (input.window.summary ?? "").slice(0, MAX_CEO_CHAT_SUMMARY_LENGTH),
      context: input.context,
      model: input.model,
    },
    input.fits,
  );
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
        message: "Le CEO est occupé pour le moment. Réessayez dans quelques secondes.",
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
    case "not_signed_in":
      return {
        message:
          "Claude n'est pas connecté sur cet ordinateur. Connectez-le, puis renvoyez votre message.",
        canRetry: true,
      };
    case "cancelled":
      return { message: "Réponse arrêtée. Vous pouvez renvoyer votre message.", canRetry: true };
  }
}
