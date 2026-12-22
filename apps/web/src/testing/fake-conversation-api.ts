import type { CeoProposal } from "@open-space/shared/domain";
import type {
  ConversationApi,
  ConversationApiFailure,
  ConversationWindow,
  HistoryPage,
  ProposalCorrections,
  ReplyDraft,
} from "@/features/organisation/application/conversation-api";
import type { ConversationMessage } from "@/features/organisation/domain/conversation";
import { err, ok, type Result } from "@/features/organisation/domain/result";
import type { TaskView } from "@/features/organisation/domain/task";
import type { MessageProposal } from "@/features/organisation/domain/task-proposal";
import { taskFixture } from "./organisation-fixtures";

/** Proposition telle que le serveur l'enregistre (une routine y est rangée comme une tâche). */
function toStored(proposal: CeoProposal): MessageProposal {
  const decision = { status: "pending" } as const;
  if (proposal.kind === "recruitment") {
    const { profileId, officeId, reason } = proposal;
    return { recruitment: { profileId, jobTitle: "Métier", officeId, reason }, decision };
  }
  const { title, description = null, officeId, agentId, reason } = proposal;
  return { task: { title, description, officeId, agentId, reason }, decision };
}

type Method =
  "history" | "context" | "send" | "recordReply" | "startNew" | "markRead" | "accept" | "decline";

/**
 * Faux en mémoire du port `ConversationApi` : un serveur à une conversation, des pannes à la demande
 * (par méthode, une fois) et les appels enregistrés.
 */
export class FakeConversationApi implements ConversationApi {
  conversationId = "conv-1";
  messages: ConversationMessage[] = [];
  unreadCount = 0;
  summary: string | null = null;
  /** Le serveur retire la proposition des prochaines réponses (agent congédié entre-temps). */
  dropProposals = false;
  /** Pages plus anciennes : `history({ before })` rend les messages de numéro inférieur. */
  pageSize = 30;
  readonly calls: { method: Method; args: unknown }[] = [];
  private readonly failures = new Map<Method, ConversationApiFailure>();
  private clock = 1_000;
  private counter = 0;

  /** Fait échouer le prochain appel de cette méthode. */
  failNext(method: Method, failure: ConversationApiFailure): void {
    this.failures.set(method, failure);
  }

  callsOf(method: Method): unknown[] {
    return this.calls.filter((call) => call.method === method).map((call) => call.args);
  }

  /** Message déjà présent sur le serveur (écrit par un autre appareil, par exemple). */
  seed(...messages: ConversationMessage[]): void {
    this.messages.push(...messages);
  }

  private begin(method: Method, args: unknown): ConversationApiFailure | null {
    this.calls.push({ method, args });
    const failure = this.failures.get(method) ?? null;
    this.failures.delete(method);
    return failure;
  }

  private append(
    author: "user" | "ceo",
    content: string,
    proposal: ConversationMessage["proposal"] = null,
  ): ConversationMessage {
    this.counter += 1;
    this.clock += 1_000;
    const message: ConversationMessage = {
      id: `srv-${this.counter}`,
      conversationId: this.conversationId,
      seq: (this.messages.at(-1)?.seq ?? 0) + 1,
      author,
      content,
      proposal,
      createdAt: this.clock,
    };
    this.messages.push(message);
    return message;
  }

  async history(
    query: { before?: number; limit?: number } = {},
  ): Promise<Result<HistoryPage, ConversationApiFailure>> {
    const failure = this.begin("history", query);
    if (failure) return err(failure);
    const limit = query.limit ?? this.pageSize;
    const eligible = this.messages.filter(
      (m) => query.before === undefined || m.seq < query.before,
    );
    const page = eligible.slice(-limit);
    return ok({
      conversationId: this.messages.length > 0 ? this.conversationId : null,
      messages: page,
      nextBefore: eligible.length > page.length ? (page[0]?.seq ?? null) : null,
      unreadCount: this.unreadCount,
    });
  }

  async context(): Promise<Result<ConversationWindow, ConversationApiFailure>> {
    const failure = this.begin("context", undefined);
    if (failure) return err(failure);
    return ok({
      conversationId: this.conversationId,
      summary: this.summary,
      messages: this.messages.slice(-10),
    });
  }

  async send(
    content: string,
  ): Promise<
    Result<{ conversationId: string; message: ConversationMessage }, ConversationApiFailure>
  > {
    const failure = this.begin("send", content);
    if (failure) return err(failure);
    return ok({
      conversationId: this.conversationId,
      message: this.append("user", content.trim()),
    });
  }

  async recordReply(
    draft: ReplyDraft,
  ): Promise<
    Result<{ message: ConversationMessage; proposalDropped: boolean }, ConversationApiFailure>
  > {
    const failure = this.begin("recordReply", draft);
    if (failure) return err(failure);
    // Idempotent par requestId, comme le serveur.
    const known = this.messages.find((m) => m.requestId === draft.requestId);
    if (known) return ok({ message: known, proposalDropped: false });
    this.unreadCount += 1;
    const proposalDropped = this.dropProposals && draft.proposal !== null;
    const message = this.append(
      "ceo",
      draft.content,
      draft.proposal && !this.dropProposals ? toStored(draft.proposal) : null,
    );
    this.messages[this.messages.length - 1] = { ...message, requestId: draft.requestId };
    return ok({ message: this.messages.at(-1)!, proposalDropped });
  }

  async startNew(): Promise<Result<{ conversationId: string }, ConversationApiFailure>> {
    const failure = this.begin("startNew", undefined);
    if (failure) return err(failure);
    this.messages = [];
    this.unreadCount = 0;
    this.conversationId = `conv-${this.counter + 2}`;
    return ok({ conversationId: this.conversationId });
  }

  async markRead(
    upToSeq?: number,
  ): Promise<Result<{ unreadCount: number }, ConversationApiFailure>> {
    const failure = this.begin("markRead", upToSeq);
    if (failure) return err(failure);
    this.unreadCount = 0;
    return ok({ unreadCount: 0 });
  }

  async accept(
    messageId: string,
    corrections?: ProposalCorrections,
  ): Promise<
    Result<{ message: ConversationMessage; task: TaskView | null }, ConversationApiFailure>
  > {
    const failure = this.begin("accept", { messageId, corrections });
    if (failure) return err(failure);
    const index = this.messages.findIndex((m) => m.id === messageId);
    const found = this.messages[index];
    if (found?.proposal && "recruitment" in found.proposal) {
      const decision = { status: "accepted", agentId: "rose", agentName: "Rose" } as const;
      const hired: ConversationMessage = {
        ...found,
        proposal: { ...found.proposal, decision: { ...decision, at: this.clock } },
      };
      this.messages[index] = hired;
      return ok({ message: hired, task: null });
    }
    if (!found?.proposal || !("task" in found.proposal)) {
      return err({ kind: "rejected", code: "not_found", message: "Message introuvable." });
    }
    const task = taskFixture({
      id: "task-created",
      title: corrections?.title ?? found.proposal.task.title,
      officeId: found.proposal.task.officeId,
      agentId: found.proposal.task.agentId,
    });
    const updated: ConversationMessage = {
      ...found,
      proposal: {
        task: found.proposal.task,
        decision: { status: "accepted", taskId: task.id, at: this.clock },
      },
    };
    this.messages[index] = updated;
    return ok({ message: updated, task });
  }

  async decline(messageId: string): Promise<Result<ConversationMessage, ConversationApiFailure>> {
    const failure = this.begin("decline", messageId);
    if (failure) return err(failure);
    const index = this.messages.findIndex((m) => m.id === messageId);
    const found = this.messages[index];
    if (!found?.proposal) {
      return err({ kind: "rejected", code: "not_found", message: "Message introuvable." });
    }
    const updated: ConversationMessage = {
      ...found,
      proposal: { ...found.proposal, decision: { status: "declined", at: this.clock } },
    };
    this.messages[index] = updated;
    return ok(updated);
  }
}
