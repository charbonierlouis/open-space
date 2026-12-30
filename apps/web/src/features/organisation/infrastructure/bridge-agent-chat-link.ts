import {
  CEO_REQUEST_ID_PATTERN,
  MAX_AGENT_CHAT_DELTA_LENGTH,
  MAX_AGENT_CHAT_REPLY_LENGTH,
  type AgentChatFailureReason,
} from "@open-space/shared/domain";
import type {
  AgentChatLink,
  AgentChatNotice,
  AgentChatRequest,
} from "../application/agent-chat-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

/** `Record` : une raison ajoutée au protocole ne compile pas tant qu'elle manque ici. */
const REASONS: Record<AgentChatFailureReason, AgentChatFailureReason> = {
  invalid_request: "invalid_request",
  agent_busy: "agent_busy",
  chat_limit: "chat_limit",
  project_unavailable: "project_unavailable",
  timeout: "timeout",
  usage_limit: "usage_limit",
  not_signed_in: "not_signed_in",
  execution_error: "execution_error",
  cancelled: "cancelled",
};
const isReason = (value: unknown): value is AgentChatFailureReason =>
  typeof value === "string" && Object.hasOwn(REASONS, value);

/** Message du bridge (non fiable) → notice ; `null` s'il ne concerne pas la discussion. */
export function toAgentChatNotice(m: ChannelMessage): AgentChatNotice | null {
  if (
    m.type !== "agent.chat_delta" &&
    m.type !== "agent.chat_done" &&
    m.type !== "agent.chat_failed"
  ) {
    return null;
  }
  const { requestId } = m;
  if (typeof requestId !== "string" || !CEO_REQUEST_ID_PATTERN.test(requestId)) return null;
  switch (m.type) {
    case "agent.chat_delta":
      return typeof m.seq === "number" &&
        Number.isSafeInteger(m.seq) &&
        m.seq >= 0 &&
        typeof m.text === "string" &&
        m.text.length <= MAX_AGENT_CHAT_DELTA_LENGTH
        ? { type: "delta", requestId, seq: m.seq, text: m.text }
        : null;
    case "agent.chat_done": {
      const text = typeof m.text === "string" ? m.text.trim() : "";
      return text && text.length <= MAX_AGENT_CHAT_REPLY_LENGTH
        ? { type: "done", requestId, text, truncated: m.truncated === true }
        : { type: "failed", requestId, reason: "execution_error" };
    }
    case "agent.chat_failed":
      return {
        type: "failed",
        requestId,
        reason: isReason(m.reason) ? m.reason : "execution_error",
      };
  }
}

/** Seules les réponses d'une demande envoyée d'ici passent : dans l'ordre, une seule fin, rien de rejoué. */
export class BridgeAgentChatLink implements AgentChatLink {
  /** Dernier morceau reçu par demande. */
  private readonly tracked = new Map<string, number>();
  private readonly listeners = new Set<(notice: AgentChatNotice) => void>();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly channel: ChannelLike) {}

  subscribe(listener: (notice: AgentChatNotice) => void): () => void {
    this.listeners.add(listener);
    this.unsubscribe ??= this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") {
        this.tracked.clear();
        this.emit({ type: "unlinked" });
        return;
      }
      if (signal.replayed) return;
      const notice = toAgentChatNotice(signal.message);
      if (notice && notice.type !== "unlinked") this.accept(notice);
    });
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.unsubscribe?.();
        this.unsubscribe = null;
      }
    };
  }

  send(request: AgentChatRequest): boolean {
    const sent = this.channel.post({ type: "agent.chat", ...request });
    if (sent) this.tracked.set(request.requestId, -1);
    return sent;
  }

  cancel(requestId: string): boolean {
    this.tracked.delete(requestId);
    return this.channel.post({ type: "agent.chat_cancel", requestId });
  }

  private accept(notice: Exclude<AgentChatNotice, { type: "unlinked" }>): void {
    const lastSeq = this.tracked.get(notice.requestId);
    if (lastSeq === undefined) return;
    if (notice.type === "delta") {
      if (notice.seq !== lastSeq + 1) return;
      this.tracked.set(notice.requestId, notice.seq);
    } else {
      this.tracked.delete(notice.requestId);
    }
    this.emit(notice);
  }

  private emit(notice: AgentChatNotice): void {
    for (const listener of [...this.listeners]) listener(notice);
  }
}
