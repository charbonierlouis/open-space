import type {
  AgentChatHooks,
  AgentChatOutcome,
  AgentChatResponder,
  AgentChatSession,
} from "../application/ports/agent-chat-responder";

/** Un appel en cours, piloté à la main par le test. */
export interface PendingAgentChat {
  session: AgentChatSession;
  hooks: AgentChatHooks;
  signal: AbortSignal;
  resolve(outcome?: AgentChatOutcome): void;
  reject(error: unknown): void;
}

export class FakeAgentChatResponder implements AgentChatResponder {
  readonly calls: PendingAgentChat[] = [];

  respond(
    session: AgentChatSession,
    hooks: AgentChatHooks,
    signal: AbortSignal,
  ): Promise<AgentChatOutcome> {
    return new Promise<AgentChatOutcome>((resolve, reject) => {
      this.calls.push({
        session,
        hooks,
        signal,
        resolve: (outcome = {}) => resolve(outcome),
        reject,
      });
    });
  }
}
