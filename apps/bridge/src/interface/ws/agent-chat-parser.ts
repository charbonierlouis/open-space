import {
  CEO_REQUEST_ID_PATTERN,
  MAX_AGENT_CHAT_COMMAND_BYTES,
  MAX_AGENT_CHAT_HISTORY_MESSAGES,
  MAX_AGENT_CHAT_INSTRUCTIONS_LENGTH,
  MAX_AGENT_CHAT_LABEL_LENGTH,
  MAX_AGENT_CHAT_MESSAGE_LENGTH,
  MAX_AGENT_CHAT_SUMMARY_LENGTH,
  MAX_AGENT_CHAT_TASK_RESULT_LENGTH,
  MAX_AGENT_CHAT_TASKS,
  MAX_AGENT_CHAT_TURN_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  MODEL_ID_PATTERN,
  type AgentChatTask,
  type AgentChatTurn,
} from "@open-space/shared/domain";
import {
  AGENT_CHAT_TASK_STATUSES,
  type AgentChatRequest,
} from "../../domain/agent-chat/agent-chat-request";

export type AgentChatCommand =
  | { kind: "chatWithAgent"; request: AgentChatRequest }
  | { kind: "chatWithAgentInvalid"; requestId: string; message: string }
  | { kind: "cancelAgentChat"; requestId: string };

export type AgentChatParseResult =
  { ok: true; command: AgentChatCommand } | { ok: false; error: string };

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const isText = (value: unknown, max: number, required = true): value is string =>
  typeof value === "string" && value.length <= max && (!required || value.trim().length > 0);

const isRequestId = (value: unknown): value is string =>
  typeof value === "string" && CEO_REQUEST_ID_PATTERN.test(value);

function parseList<T>(
  value: unknown,
  max: number,
  parse: (item: Record<string, unknown>) => T | null,
): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const items: T[] = [];
  for (const raw of value) {
    const item = record(raw);
    const parsed = item && parse(item);
    if (!parsed) return null;
    items.push(parsed);
  }
  return items;
}

function parseTurn({ author, text }: Record<string, unknown>): AgentChatTurn | null {
  if (author !== "user" && author !== "agent") return null;
  return isText(text, MAX_AGENT_CHAT_TURN_LENGTH) ? { author, text } : null;
}

function parseTask({ title, status, result }: Record<string, unknown>): AgentChatTask | null {
  const known = AGENT_CHAT_TASK_STATUSES.find((s) => s === status);
  if (!known || !isText(title, MAX_TASK_TITLE_LENGTH)) return null;
  if (result === undefined) return { title, status: known };
  return isText(result, MAX_AGENT_CHAT_TASK_RESULT_LENGTH, false)
    ? { title, status: known, result }
    : null;
}

/** Traduit `agent.chat` ; un refus ne reprend jamais le contenu reçu. */
export function parseAgentChat(data: Record<string, unknown>, raw: string): AgentChatParseResult {
  const { requestId, agentId, workingDirectory, model, summary } = data;
  if (!isRequestId(requestId)) return { ok: false, error: "agent.chat : requestId invalide" };
  const refuse = (message: string): AgentChatParseResult => ({
    ok: true,
    command: { kind: "chatWithAgentInvalid", requestId, message },
  });

  if (Buffer.byteLength(raw, "utf8") > MAX_AGENT_CHAT_COMMAND_BYTES) {
    return refuse("commande trop volumineuse");
  }
  const message = typeof data.message === "string" ? data.message.trim() : "";
  if (!isText(message, MAX_AGENT_CHAT_MESSAGE_LENGTH)) {
    return refuse(`message invalide (1 à ${MAX_AGENT_CHAT_MESSAGE_LENGTH} caractères)`);
  }
  if (!isText(agentId, MAX_AGENT_CHAT_LABEL_LENGTH)) return refuse("agent invalide");
  const agent = record(data.agent);
  if (
    !agent ||
    !isText(agent.name, MAX_AGENT_CHAT_LABEL_LENGTH) ||
    !isText(agent.role, MAX_AGENT_CHAT_LABEL_LENGTH, false) ||
    !isText(agent.instructions, MAX_AGENT_CHAT_INSTRUCTIONS_LENGTH, false)
  ) {
    return refuse("profil de l'agent invalide");
  }
  const office = record(data.office);
  if (!office || !isText(office.name, MAX_AGENT_CHAT_LABEL_LENGTH, false)) {
    return refuse("bureau invalide");
  }
  if (typeof workingDirectory !== "string" || workingDirectory === "") {
    return refuse("dossier du bureau manquant");
  }
  const tasks = parseList(data.tasks, MAX_AGENT_CHAT_TASKS, parseTask);
  if (!tasks) return refuse("tâches invalides");
  const history = parseList(data.history, MAX_AGENT_CHAT_HISTORY_MESSAGES, parseTurn);
  if (!history) return refuse("historique invalide");
  if (!isText(summary, MAX_AGENT_CHAT_SUMMARY_LENGTH, false)) return refuse("résumé invalide");
  if (typeof model !== "string" || (model !== "" && !MODEL_ID_PATTERN.test(model))) {
    return refuse("modèle invalide");
  }
  return {
    ok: true,
    command: {
      kind: "chatWithAgent",
      request: {
        requestId,
        agentId,
        agent: { name: agent.name, role: agent.role, instructions: agent.instructions },
        office: { name: office.name },
        workingDirectory,
        tasks,
        history,
        summary,
        message,
        model,
      },
    },
  };
}

export function parseAgentChatCancel({ requestId }: Record<string, unknown>): AgentChatParseResult {
  return isRequestId(requestId)
    ? { ok: true, command: { kind: "cancelAgentChat", requestId } }
    : { ok: false, error: "agent.chat_cancel : requestId invalide" };
}
