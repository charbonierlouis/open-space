import {
  AGENT_CHAT_PROTOCOL_VERSION,
  type AgentChatFailureReason,
  type AgentChatProfile,
  type AgentChatTask,
  type AgentChatTurn,
  type Id,
} from "@open-space/shared/domain";
import { MAX_TASK_DESCRIPTION_LENGTH, MAX_TASK_TITLE_LENGTH } from "./task";

// Discussion avec un agent vue du navigateur (#404) : ce qui part au bridge, quand elle est ouverte et
// ce qu'on dit quand elle échoue.

export interface AgentChatMessage {
  readonly id: Id;
  readonly conversationId: Id;
  readonly seq: number;
  readonly author: AgentChatTurn["author"];
  readonly content: string;
  readonly createdAt: number;
}

/**
 * Page relue, complétée des messages affichés depuis (envoyés pendant la lecture) : une réponse en
 * retard n'efface rien. Les messages d'une autre conversation sont écartés.
 */
export function withNewerMessages(
  page: { readonly conversationId: Id | null; readonly messages: readonly AgentChatMessage[] },
  shown: readonly AgentChatMessage[],
): readonly AgentChatMessage[] {
  const lastSeq = page.messages.at(-1)?.seq ?? 0;
  return [
    ...page.messages,
    ...shown.filter((m) => m.conversationId === page.conversationId && m.seq > lastSeq),
  ];
}

export interface AgentChatConversation {
  readonly id: Id;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** `null` : la conversation en cours. */
  readonly endedAt: number | null;
}

/** Ce que le serveur rassemble pour l'agent. */
export interface AgentChatContext {
  readonly conversationId: Id | null;
  readonly agent: AgentChatProfile;
  readonly office: { readonly name: string };
  readonly workingDirectory: string;
  readonly tasks: AgentChatTask[];
  /** Du plus ancien au plus récent ; le dernier message enregistré en fait partie. */
  readonly history: AgentChatTurn[];
  readonly summary: string;
  readonly model: string;
}

export interface AgentChatRequest extends Omit<AgentChatContext, "conversationId"> {
  readonly requestId: string;
  readonly agentId: Id;
  readonly message: string;
}

/** `null` : rien n'attend de réponse. */
export function composeAgentChatRequest(
  context: AgentChatContext,
  { requestId, agentId }: { requestId: string; agentId: Id },
): AgentChatRequest | null {
  const last = context.history.at(-1);
  if (last?.author !== "user") return null;
  const { agent, office, workingDirectory, tasks, summary, model } = context;
  return {
    requestId,
    agentId,
    agent,
    office,
    workingDirectory,
    tasks,
    history: context.history.slice(0, -1),
    summary,
    message: last.text,
    model,
  };
}

export type AgentChatAccess =
  | { readonly kind: "available" }
  | { readonly kind: "offline" | "outdated" | "no_project"; readonly reason: string };

export function agentChatAccess(state: {
  connected: boolean;
  protocolVersion: number | null;
  hasProject: boolean;
}): AgentChatAccess {
  if (!state.hasProject) {
    return { kind: "no_project", reason: "Le bureau de cet agent n'a pas de projet." };
  }
  if (!state.connected) {
    return { kind: "offline", reason: "L'ordinateur n'est pas relié." };
  }
  if ((state.protocolVersion ?? 0) < AGENT_CHAT_PROTOCOL_VERSION) {
    return { kind: "outdated", reason: "Mettez à jour l'assistant pour discuter avec un agent." };
  }
  return { kind: "available" };
}

/** Pourquoi une réponse n'est pas venue (en plus des raisons du protocole). */
export type AgentChatExchangeFailure =
  AgentChatFailureReason | "link_lost" | "not_saved" | "context_unavailable";

export function describeAgentChatFailure(reason: AgentChatExchangeFailure, name: string): string {
  switch (reason) {
    case "timeout":
      return `${name} n'a pas répondu en 120 secondes : la réponse a été arrêtée.`;
    case "agent_busy":
      return `${name} répond déjà à un message. Réessayez dans un instant.`;
    case "chat_limit":
      return "Trop de discussions en même temps : attendez la fin d'une réponse, puis réessayez.";
    case "project_unavailable":
      return "Le dossier du projet de son bureau est introuvable ou interdit sur cet ordinateur.";
    case "usage_limit":
      return "La limite d'utilisation de Claude est atteinte.";
    case "not_signed_in":
      return "Claude n'est pas connecté sur votre ordinateur.";
    case "link_lost":
      return "La liaison avec l'ordinateur a été perdue.";
    case "not_saved":
      return "La réponse est arrivée mais n'a pas pu être enregistrée.";
    case "context_unavailable":
      return "La demande n'a pas pu être préparée.";
    case "cancelled":
      return "Réponse arrêtée.";
    case "invalid_request":
    case "execution_error":
      return `${name} n'a pas pu répondre.`;
  }
}

export function workingOnNotice(
  name: string,
  tasks: readonly { title: string; status: string }[],
): string | null {
  const task = tasks.find((candidate) => candidate.status === "in_progress");
  return task
    ? `${name} travaille sur « ${task.title} ». Discuter n'interrompt pas sa tâche.`
    : null;
}

export interface AgentChatTaskDraft {
  readonly title: string;
  readonly description: string;
  /** Un des deux textes a été coupé à la limite du formulaire. */
  readonly truncated: boolean;
}

/** Coupe à `max` unités, « … » comprise, sans séparer les deux moitiés d'un caractère. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

/** La tâche proposée depuis une discussion (#405), sans appel à Claude. `null` : rien à reprendre. */
export function taskDraftFromChat(
  messages: readonly Pick<AgentChatMessage, "author" | "content">[],
  name: string,
  limits = { title: MAX_TASK_TITLE_LENGTH, description: MAX_TASK_DESCRIPTION_LENGTH },
): AgentChatTaskDraft | null {
  const index = messages.findLastIndex((message) => message.author === "user");
  const request = messages[index]?.content.trim();
  if (!request) return null;
  const reply = messages
    .slice(index + 1)
    .findLast((message) => message.author === "agent")
    ?.content.trim();
  const title = request.replace(/\s+/g, " ");
  const description = [
    `Demande :\n${request}`,
    ...(reply ? [`Réponse de ${name} :\n${reply}`] : []),
  ].join("\n\n");
  return {
    title: cut(title, limits.title),
    description: cut(description, limits.description),
    truncated: title.length > limits.title || description.length > limits.description,
  };
}
