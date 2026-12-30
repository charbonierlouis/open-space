import type { AgentChatTask, AgentChatTurn, Id } from "@open-space/shared/domain";
import type { AgentConversationApi, AgentHistoryPage } from "../application/agent-conversation-api";
import type { CompanyApiFailure } from "../application/company-api";
import type {
  AgentChatContext,
  AgentChatConversation,
  AgentChatMessage,
} from "../domain/agent-chat";
import { err, ok, type Result } from "../domain/result";
import type { FetchLike } from "./http-company-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE } from "./http-json";

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isAuthor = (value: unknown): value is AgentChatTurn["author"] =>
  value === "user" || value === "agent";

function toMessage(raw: unknown): AgentChatMessage | null {
  if (!isObject(raw)) return null;
  const { id, conversationId, seq, author, content, createdAt } = raw;
  return isString(id) &&
    isString(conversationId) &&
    isNumber(seq) &&
    isAuthor(author) &&
    isString(content) &&
    isNumber(createdAt)
    ? { id, conversationId, seq, author, content, createdAt }
    : null;
}

function toConversation(raw: unknown): AgentChatConversation | null {
  if (!isObject(raw)) return null;
  const { id, createdAt, updatedAt, endedAt } = raw;
  return isString(id) &&
    isNumber(createdAt) &&
    isNumber(updatedAt) &&
    (endedAt === null || isNumber(endedAt))
    ? { id, createdAt, updatedAt, endedAt }
    : null;
}

/** Tous lisibles, sinon `null`. */
function all<T>(raw: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const items: T[] = [];
  for (const item of raw) {
    const value = read(item);
    if (value === null) return null;
    items.push(value);
  }
  return items;
}

const toTurn = (raw: unknown): AgentChatTurn | null =>
  isObject(raw) && isAuthor(raw.author) && isString(raw.text)
    ? { author: raw.author, text: raw.text }
    : null;

const TASK_STATUSES = ["backlog", "todo", "in_progress", "review", "done"] as const;

function toTask(raw: unknown): AgentChatTask | null {
  if (!isObject(raw) || !isString(raw.title)) return null;
  const status = TASK_STATUSES.find((candidate) => candidate === raw.status);
  if (!status) return null;
  return {
    title: raw.title,
    status,
    ...(isString(raw.result) ? { result: raw.result } : {}),
  };
}

function toContext(raw: unknown): AgentChatContext | null {
  if (!isObject(raw) || !isObject(raw.agent) || !isObject(raw.office)) return null;
  const { conversationId, workingDirectory, summary, model } = raw;
  const { name, role, instructions } = raw.agent;
  const officeName = raw.office.name;
  const tasks = all(raw.tasks, toTask);
  const history = all(raw.history, toTurn);
  if (
    !(conversationId === null || isString(conversationId)) ||
    !isString(name) ||
    !isString(role) ||
    !isString(instructions) ||
    !isString(officeName) ||
    !isString(workingDirectory) ||
    !isString(summary) ||
    !isString(model) ||
    tasks === null ||
    history === null
  ) {
    return null;
  }
  return {
    conversationId,
    agent: { name, role, instructions },
    office: { name: officeName },
    workingDirectory,
    tasks,
    history,
    summary,
    model,
  };
}

export class HttpAgentConversationApi implements AgentConversationApi {
  constructor(private readonly fetchFn: FetchLike) {}

  history(agentId: Id, query: { conversationId?: Id; before?: number } = {}) {
    const path = query.conversationId
      ? `conversations/${encodeURIComponent(query.conversationId)}`
      : "conversation";
    const suffix = query.before === undefined ? "" : `?before=${query.before}`;
    return this.read(agentId, `${path}${suffix}`, {}, (body): AgentHistoryPage | null => {
      if (!isObject(body)) return null;
      const { conversation, nextBefore } = body;
      const messages = all(body.messages, toMessage);
      const id = conversation === null ? null : toId(conversation);
      return messages && id !== undefined && (nextBefore === null || isNumber(nextBefore))
        ? { conversationId: id, messages, nextBefore }
        : null;
    });
  }

  list(agentId: Id) {
    return this.read(agentId, "conversations", {}, (body) => {
      const conversations = isObject(body) ? all(body.conversations, toConversation) : null;
      return conversations ? { conversations } : null;
    });
  }

  context(agentId: Id) {
    return this.read(agentId, "conversation/context", {}, toContext);
  }

  send(agentId: Id, content: string) {
    return this.read(agentId, "conversation/messages", post({ content }), toSavedMessage);
  }

  recordReply(agentId: Id, draft: { conversationId: Id; requestId: string; content: string }) {
    return this.read(agentId, "conversation/replies", post(draft), toSavedMessage);
  }

  startNew(agentId: Id) {
    return this.write(agentId, "conversation/new", post({}));
  }

  remove(agentId: Id, conversationId: Id) {
    return this.write(agentId, `conversations/${encodeURIComponent(conversationId)}`, {
      method: "DELETE",
      headers: JSON_HEADERS,
    });
  }

  private call(agentId: Id, path: string, init: RequestInit) {
    return sendJson(this.fetchFn, `/api/agents/${encodeURIComponent(agentId)}/${path}`, {
      cache: "no-store",
      ...init,
    });
  }

  private async write(
    agentId: Id,
    path: string,
    init: RequestInit,
  ): Promise<Result<null, CompanyApiFailure>> {
    const sent = await this.call(agentId, path, init);
    return sent.ok ? ok(null) : sent;
  }

  private async read<T>(
    agentId: Id,
    path: string,
    init: RequestInit,
    parse: (body: unknown) => T | null,
  ): Promise<Result<T, CompanyApiFailure>> {
    const sent = await this.call(agentId, path, init);
    if (!sent.ok) return sent;
    const value = parse(sent.value.body);
    return value === null ? err(UNAVAILABLE) : ok(value);
  }
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: JSON_HEADERS,
  body: JSON.stringify(body),
});
const toId = (raw: unknown): Id | undefined =>
  isObject(raw) && isString(raw.id) ? raw.id : undefined;
const toSavedMessage = (body: unknown): AgentChatMessage | null =>
  isObject(body) ? toMessage(body.message) : null;
