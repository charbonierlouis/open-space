import {
  AGENT_CHAT_TIMEOUT_MS,
  MAX_AGENT_CHAT_DELTA_LENGTH,
  MAX_AGENT_CHAT_REPLY_LENGTH,
} from "@open-space/shared/domain";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_AGENT_CHATS_PER_BRIDGE } from "../domain/agent-chat/agent-chat-limits";
import type { AgentChatEvent } from "../domain/agent-chat/events";
import { agentChatRequest } from "../testing/agent-chat-fixtures";
import { FakeAgentChatResponder } from "../testing/fake-agent-chat-responder";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { ChatWithAgent } from "./chat-with-agent";
import { AgentChatUsageLimitError } from "./ports/agent-chat-responder";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

const root = path.resolve("/racine");
const project = path.join(root, "projet");

/** Faux minimal, indépendant de la plateforme : la racine et un seul bureau existent. */
const fs = {
  realPath: (target: string) =>
    [root, project].includes(path.resolve(target)) ? path.resolve(target) : null,
  isDirectory: () => true,
} as unknown as WorkspaceFileSystem;

function setup() {
  const responder = new FakeAgentChatResponder();
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const chat = new ChatWithAgent({
    responder,
    scheduler,
    logger,
    fs,
    workspaceRoot: root,
  });
  const emitted: AgentChatEvent[] = [];
  const emit = (event: AgentChatEvent) => emitted.push(event);
  const start = (requestId = "m1", agentId = "a1", connectionId = "c1") =>
    chat.execute(connectionId, agentChatRequest({ requestId, agentId }), emit);
  return { responder, scheduler, logger, chat, emitted, emit, start };
}

const failed = (requestId: string, reason: string) =>
  expect.objectContaining({ kind: "AgentChatFailed", requestId, reason });

describe("ChatWithAgent", () => {
  it("fait répondre au fil de l'eau dans le dossier du bureau, puis conclut une seule fois", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    const { session, hooks, resolve } = responder.calls[0]!;
    expect(session.cwd).toBe(project);
    hooks.onText("Bonjour\u0007");
    resolve();
    await done;
    hooks.onText("trop tard");
    expect(emitted).toEqual([
      { kind: "AgentChatDelta", requestId: "m1", seq: 0, text: "Bonjour[U+0007]" },
      { kind: "AgentChatDone", requestId: "m1", text: "Bonjour[U+0007]", truncated: false },
    ]);
  });

  it("coupe une réponse trop longue et arrête la session", () => {
    const { responder, start, emitted } = setup();
    void start();
    responder.calls[0]!.hooks.onText("a".repeat(MAX_AGENT_CHAT_REPLY_LENGTH + 1));
    expect(responder.calls[0]!.signal.aborted).toBe(true);
    expect(emitted.at(-1)).toMatchObject({ kind: "AgentChatDone", truncated: true });
    for (const event of emitted) {
      if (event.kind === "AgentChatDelta") {
        expect(event.text.length).toBeLessThanOrEqual(MAX_AGENT_CHAT_DELTA_LENGTH);
      }
    }
  });

  it.each(["absent", "../ailleurs"])(
    "refuse le dossier %s sans ouvrir de session (le faux ne sait rien créer)",
    async (workingDirectory) => {
      const { chat, responder, emit, emitted } = setup();
      await chat.execute("c1", agentChatRequest({ workingDirectory }), emit);
      expect(emitted).toEqual([failed("m1", "project_unavailable")]);
      expect(responder.calls).toEqual([]);
    },
  );

  it("n'accepte qu'une réponse à la fois par agent, même d'une autre connexion", () => {
    const { start, emitted, responder } = setup();
    void start("m1", "a1", "c1");
    void start("m2", "a1", "c2");
    expect(emitted).toEqual([failed("m2", "agent_busy")]);
    expect(responder.calls).toHaveLength(1);
  });

  it("plafonne les discussions du bridge et refuse immédiatement au-delà", () => {
    const { start, emitted, responder } = setup();
    for (let i = 0; i < MAX_AGENT_CHATS_PER_BRIDGE; i++) void start(`m${i}`, `a${i}`);
    void start("de-trop", "a-de-trop");
    expect(MAX_AGENT_CHATS_PER_BRIDGE).toBe(2);
    expect(emitted).toEqual([failed("de-trop", "chat_limit")]);
    expect(responder.calls).toHaveLength(2);
  });

  it("arrête au bout du délai", () => {
    const { start, scheduler, emitted, responder } = setup();
    void start();
    expect(scheduler.pendingDelays).toEqual([AGENT_CHAT_TIMEOUT_MS]);
    scheduler.fireAll();
    expect(emitted).toEqual([failed("m1", "timeout")]);
    expect(responder.calls[0]!.signal.aborted).toBe(true);
  });

  it("n'annule que la demande de la connexion qui l'a faite", () => {
    const { chat, start, emit, emitted } = setup();
    void start();
    chat.cancel("autre", "m1", emit);
    expect(emitted).toEqual([]);
    chat.cancel("c1", "m1", emit);
    expect(emitted).toEqual([failed("m1", "cancelled")]);
  });

  it("s'arrête sans rien émettre à la fermeture de la connexion", () => {
    const { chat, start, emitted, responder } = setup();
    void start();
    chat.release("c1");
    expect(emitted).toEqual([]);
    expect(responder.calls[0]!.signal.aborted).toBe(true);
  });

  it.each([
    [new AgentChatUsageLimitError(), "usage_limit"],
    [new Error("détail interne"), "execution_error"],
  ])("traduit l'échec sans divulguer le détail (%#)", async (error, reason) => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.reject(error);
    await done;
    expect(emitted).toEqual([failed("m1", reason)]);
    expect(JSON.stringify(emitted)).not.toContain("détail interne");
  });

  it("signale une réponse vide comme un échec, et libère la place", async () => {
    const { responder, start, emitted, chat } = setup();
    const done = start();
    responder.calls[0]!.resolve();
    await done;
    expect(emitted).toEqual([failed("m1", "execution_error")]);
    expect(chat.activeCount).toBe(0);
  });
});
