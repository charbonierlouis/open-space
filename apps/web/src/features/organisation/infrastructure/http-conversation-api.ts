import type { CeoProposal, Id } from "@open-space/shared/domain";
import type {
  ConversationApi,
  ConversationApiFailure,
  ConversationWindow,
  HistoryPage,
  ProposalCorrections,
  ReplyDraft,
} from "../application/conversation-api";
import type { ConversationMessage } from "../domain/conversation";
import { err, ok, type Result } from "../domain/result";
import type { RoutineSchedule } from "../domain/routine-schedule";
import type {
  ProposalDecision,
  RecruitmentProposalDecision,
  RoutineProposalDecision,
} from "../domain/task-proposal";
import type { TaskView } from "../domain/task";
import type { FetchLike } from "./http-company-api";
import { toTask } from "./http-organisation-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE, type Json } from "./http-json";

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function toDecision(raw: unknown): ProposalDecision | null {
  if (!isObject(raw)) return null;
  switch (raw.status) {
    case "pending":
      return { status: "pending" };
    case "accepted":
      return isString(raw.taskId) && isCount(raw.at)
        ? { status: "accepted", taskId: raw.taskId, at: raw.at }
        : null;
    case "declined":
      return isCount(raw.at) ? { status: "declined", at: raw.at } : null;
    default:
      return null;
  }
}

function toRoutineDecision(raw: unknown): RoutineProposalDecision | null {
  if (!isObject(raw)) return null;
  if (raw.status !== "accepted") return toDecision(raw) as RoutineProposalDecision | null;
  return isString(raw.routineId) && isCount(raw.at)
    ? { status: "accepted", routineId: raw.routineId, at: raw.at }
    : null;
}

function toRoutineProposal(
  raw: Record<string, unknown>,
): ConversationMessage["proposal"] | undefined {
  const routine = raw.routine as Record<string, unknown>;
  const { title, description, officeId, agentId, schedule, timeZone, reason } = routine;
  const decision = toRoutineDecision(raw.decision);
  if (
    !isString(title) ||
    !(description === null || isString(description)) ||
    !isString(officeId) ||
    !isString(agentId) ||
    !isObject(schedule) ||
    !isString(schedule.kind) ||
    !isString(timeZone) ||
    !isString(reason) ||
    decision === null
  ) {
    return undefined;
  }
  // Planning du serveur (déjà validé) : repris tel quel.
  return {
    routine: {
      title,
      description,
      officeId,
      agentId,
      schedule: schedule as unknown as RoutineSchedule,
      timeZone,
      reason,
    },
    decision,
  };
}

function toRecruitmentDecision(raw: unknown): RecruitmentProposalDecision | null {
  if (!isObject(raw)) return null;
  if (raw.status !== "accepted") return toDecision(raw) as RecruitmentProposalDecision | null;
  const { agentId, agentName, at } = raw;
  return isString(agentId) && isString(agentName) && isCount(at)
    ? { status: "accepted", agentId, agentName, at }
    : null;
}

function toRecruitmentProposal(
  recruitment: Record<string, unknown>,
  rawDecision: unknown,
): ConversationMessage["proposal"] | undefined {
  const { profileId, jobTitle, officeId, reason } = recruitment;
  const decision = toRecruitmentDecision(rawDecision);
  if (
    !isString(profileId) ||
    !isString(jobTitle) ||
    !isString(officeId) ||
    !isString(reason) ||
    decision === null
  ) {
    return undefined;
  }
  return { recruitment: { profileId, jobTitle, officeId, reason }, decision };
}

function toProposal(raw: unknown): ConversationMessage["proposal"] | undefined {
  if (raw === null) return null;
  if (isObject(raw) && isObject(raw.routine)) return toRoutineProposal(raw);
  if (isObject(raw) && isObject(raw.recruitment)) {
    return toRecruitmentProposal(raw.recruitment, raw.decision);
  }
  if (!isObject(raw) || !isObject(raw.task)) return undefined;
  const { title, description, officeId, agentId, reason } = raw.task;
  const decision = toDecision(raw.decision);
  if (
    !isString(title) ||
    !(description === null || isString(description)) ||
    !isString(officeId) ||
    !isString(agentId) ||
    !isString(reason) ||
    decision === null
  ) {
    return undefined;
  }
  return { task: { title, description, officeId, agentId, reason }, decision };
}

/** Message tel que l'API le renvoie ; `null` si un champ manque ou est invalide. */
function toMessage(raw: unknown): ConversationMessage | null {
  if (!isObject(raw)) return null;
  const { id, conversationId, seq, author, content, createdAt } = raw;
  const proposal = toProposal(raw.proposal);
  if (
    !isString(id) ||
    !isString(conversationId) ||
    !isCount(seq) ||
    (author !== "user" && author !== "ceo") ||
    !isString(content) ||
    !isCount(createdAt) ||
    proposal === undefined
  ) {
    return null;
  }
  return { id, conversationId, seq, author, content, proposal, createdAt };
}

function toMessages(raw: unknown): ConversationMessage[] | null {
  if (!Array.isArray(raw)) return null;
  const messages = raw.map(toMessage);
  return messages.every((message) => message !== null) ? messages : null;
}

const conversationIdOf = (raw: unknown): Id | null | undefined =>
  raw === null ? null : isObject(raw) && isString(raw.id) ? raw.id : undefined;

/** Adapter `fetch` du port `ConversationApi` : `/api/conversation` (#126). */
export class HttpConversationApi implements ConversationApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async history(
    query: { before?: number; limit?: number } = {},
  ): Promise<Result<HistoryPage, ConversationApiFailure>> {
    const params = new URLSearchParams();
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.before !== undefined) params.set("before", String(query.before));
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    const body = await this.call(`/api/conversation${suffix}`, { cache: "no-store" });
    if (!body.ok) return body;
    const value = body.value;
    if (!isObject(value)) return err(UNAVAILABLE);
    const conversationId = conversationIdOf(value.conversation);
    const newestFirst = toMessages(value.messages);
    const { nextBefore, unreadCount } = value;
    if (
      conversationId === undefined ||
      newestFirst === null ||
      !(nextBefore === null || isCount(nextBefore)) ||
      !isCount(unreadCount)
    ) {
      return err(UNAVAILABLE);
    }
    return ok({
      conversationId,
      messages: newestFirst.reverse(),
      nextBefore,
      unreadCount,
    });
  }

  async context(): Promise<Result<ConversationWindow, ConversationApiFailure>> {
    const body = await this.call("/api/conversation/context", { cache: "no-store" });
    if (!body.ok) return body;
    const value = body.value;
    if (!isObject(value)) return err(UNAVAILABLE);
    const messages = toMessages(value.messages);
    const { conversationId, summary } = value;
    if (
      !isString(conversationId) ||
      messages === null ||
      !(summary === null || isString(summary))
    ) {
      return err(UNAVAILABLE);
    }
    return ok({ conversationId, summary, messages });
  }

  async send(
    content: string,
  ): Promise<Result<{ conversationId: Id; message: ConversationMessage }, ConversationApiFailure>> {
    const body = await this.call("/api/conversation/messages", this.write({ content }));
    if (!body.ok) return body;
    const message = isObject(body.value) ? toMessage(body.value.message) : null;
    return message ? ok({ conversationId: message.conversationId, message }) : err(UNAVAILABLE);
  }

  async recordReply(
    draft: ReplyDraft,
  ): Promise<
    Result<{ message: ConversationMessage; proposalDropped: boolean }, ConversationApiFailure>
  > {
    const body = await this.call(
      "/api/conversation/ceo-replies",
      this.write({
        conversationId: draft.conversationId,
        requestId: draft.requestId,
        content: draft.content,
        ...(draft.proposal && { proposal: proposalBody(draft.proposal) }),
      }),
    );
    if (!body.ok) return body;
    const message = isObject(body.value) ? toMessage(body.value.message) : null;
    return message && isObject(body.value)
      ? ok({ message, proposalDropped: body.value.proposalDropped === true })
      : err(UNAVAILABLE);
  }

  async startNew(): Promise<Result<{ conversationId: Id }, ConversationApiFailure>> {
    const body = await this.call("/api/conversation/new", this.write({}));
    if (!body.ok) return body;
    const conversationId = isObject(body.value) ? conversationIdOf(body.value.conversation) : null;
    return typeof conversationId === "string" ? ok({ conversationId }) : err(UNAVAILABLE);
  }

  async markRead(
    upToSeq?: number,
  ): Promise<Result<{ unreadCount: number }, ConversationApiFailure>> {
    const body = await this.call(
      "/api/conversation/read",
      this.write(upToSeq === undefined ? {} : { upToSeq }),
    );
    if (!body.ok) return body;
    return isObject(body.value) && isCount(body.value.unreadCount)
      ? ok({ unreadCount: body.value.unreadCount })
      : err(UNAVAILABLE);
  }

  async accept(
    messageId: Id,
    corrections?: ProposalCorrections,
  ): Promise<
    Result<{ message: ConversationMessage; task: TaskView | null }, ConversationApiFailure>
  > {
    const body = await this.call(
      `/api/conversation/messages/${encodeURIComponent(messageId)}/accept`,
      this.write({ ...corrections }),
    );
    if (!body.ok) return body;
    if (!isObject(body.value)) return err(UNAVAILABLE);
    const message = toMessage(body.value.message);
    // Routine ou recrutement : la réponse n'a pas de `task`, le sort est dans le message.
    if (message?.proposal && !("task" in message.proposal)) return ok({ message, task: null });
    const task = body.value.task === null ? null : toTask(body.value.task);
    return message && (task !== null || body.value.task === null)
      ? ok({ message, task })
      : err(UNAVAILABLE);
  }

  async decline(messageId: Id): Promise<Result<ConversationMessage, ConversationApiFailure>> {
    const body = await this.call(
      `/api/conversation/messages/${encodeURIComponent(messageId)}/decline`,
      this.write({}),
    );
    return this.oneMessage(body);
  }

  private oneMessage(
    body: Result<unknown, ConversationApiFailure>,
  ): Result<ConversationMessage, ConversationApiFailure> {
    if (!body.ok) return body;
    const message = isObject(body.value) ? toMessage(body.value.message) : null;
    return message ? ok(message) : err(UNAVAILABLE);
  }

  private write(body: Json): RequestInit {
    return {
      method: "POST",
      cache: "no-store",
      headers: JSON_HEADERS,
      body: JSON.stringify(body),
    };
  }

  /** Corps JSON d'un succès (illisible : indisponible), sinon l'échec. */
  private async call(
    url: string,
    init: RequestInit,
  ): Promise<Result<unknown, ConversationApiFailure>> {
    const reply = await sendJson(this.fetchFn, url, init);
    if (!reply.ok) return reply;
    return reply.value.body === null ? err(UNAVAILABLE) : ok(reply.value.body);
  }
}

/** Le serveur reçoit la description absente comme `null` (jamais `undefined`, que JSON efface). */
const proposalBody = (proposal: CeoProposal): Json => {
  if (proposal.kind === "recruitment") return { ...proposal };
  return proposal.kind === "routine"
    ? {
        kind: "routine",
        title: proposal.title,
        description: proposal.description ?? null,
        officeId: proposal.officeId,
        agentId: proposal.agentId,
        schedule: proposal.schedule,
        timeZone: proposal.timeZone,
        reason: proposal.reason,
      }
    : {
        title: proposal.title,
        description: proposal.description ?? null,
        officeId: proposal.officeId,
        agentId: proposal.agentId,
        reason: proposal.reason,
      };
};
