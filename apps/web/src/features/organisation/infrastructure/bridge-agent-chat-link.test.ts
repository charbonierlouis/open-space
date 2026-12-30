import { describe, expect, it } from "vitest";
import type { AgentChatNotice } from "../application/agent-chat-link";
import { BridgeAgentChatLink, toAgentChatNotice } from "./bridge-agent-chat-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal = Parameters<Parameters<ChannelLike["subscribe"]>[0]>[0];

function setup() {
  let listener: (signal: Signal) => void = () => {};
  const posted: unknown[] = [];
  const channel = {
    subscribe: (next: (signal: Signal) => void) => {
      listener = next;
      return () => {};
    },
    post: (message: unknown) => posted.push(message) > 0,
  } as unknown as ChannelLike;
  const link = new BridgeAgentChatLink(channel);
  const notices: AgentChatNotice[] = [];
  link.subscribe((notice) => notices.push(notice));
  const receive = (message: Record<string, unknown>) =>
    listener({ type: "message", replayed: false, message: message as ChannelMessage } as Signal);
  return { link, posted, notices, receive };
}

const REQUEST = {
  requestId: "r-12345678",
  agentId: "a-1",
  agent: { name: "Camille", role: "Dev", instructions: "" },
  office: { name: "Studio" },
  workingDirectory: "/p",
  tasks: [],
  history: [],
  summary: "",
  message: "Bonjour",
  model: "",
};

describe("BridgeAgentChatLink", () => {
  it("envoie agent.chat et agent.chat_cancel", () => {
    const { link, posted } = setup();
    expect(link.send(REQUEST)).toBe(true);
    link.cancel(REQUEST.requestId);
    expect(posted).toEqual([
      { type: "agent.chat", ...REQUEST },
      { type: "agent.chat_cancel", requestId: REQUEST.requestId },
    ]);
  });

  it("ne transmet que les réponses d'une demande envoyée d'ici, dans l'ordre et une seule fin", () => {
    const { link, notices, receive } = setup();
    link.send(REQUEST);
    const { requestId } = REQUEST;
    receive({ type: "agent.chat_delta", requestId: "r-autre-000", seq: 0, text: "x" });
    receive({ type: "agent.chat_delta", requestId, seq: 0, text: "a" });
    receive({ type: "agent.chat_delta", requestId, seq: 0, text: "a" });
    receive({ type: "agent.chat_done", requestId, text: "a", truncated: false });
    receive({ type: "agent.chat_done", requestId, text: "a", truncated: false });
    expect(notices.map((n) => n.type)).toEqual(["delta", "done"]);
  });

  it("traite une fin illisible comme un échec", () => {
    expect(
      toAgentChatNotice({
        type: "agent.chat_done",
        requestId: REQUEST.requestId,
        text: "",
        truncated: false,
      } as unknown as ChannelMessage),
    ).toEqual({ type: "failed", requestId: REQUEST.requestId, reason: "execution_error" });
  });
});
