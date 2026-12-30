import { describe, expect, it } from "vitest";
import { IDLE_AGENT_CHAT, type AgentChatState } from "../application/agent-chat";
import {
  agentChatScreen,
  agentComposerView,
  agentExchangeView,
  conversationLabel,
  needsAgentResend,
} from "./agent-chat-view";

const ready: AgentChatState = { ...IDLE_AGENT_CHAT, load: "ready" };
const mine = {
  id: "m",
  conversationId: "c",
  seq: 1,
  author: "user" as const,
  content: "Bonjour",
  createdAt: 0,
};
const access = { kind: "available" as const };

describe("vue de la discussion avec un agent", () => {
  it("choisit l'écran", () => {
    expect(agentChatScreen(IDLE_AGENT_CHAT)).toBe("loading");
    expect(agentChatScreen({ ...ready, load: "error" })).toBe("error");
    expect(agentChatScreen(ready)).toBe("empty");
    expect(agentChatScreen({ ...ready, messages: [mine] })).toBe("conversation");
    expect(agentChatScreen({ ...ready, history: [] })).toBe("history");
  });

  it("propose de renvoyer un message resté sans réponse", () => {
    expect(needsAgentResend({ ...ready, messages: [mine] })).toBe(true);
    expect(needsAgentResend({ ...ready, messages: [mine], viewing: "old" })).toBe(false);
    expect(needsAgentResend(ready)).toBe(false);
  });

  it("montre l'attente, le texte au fil de l'eau puis l'échec avec une sortie", () => {
    expect(agentExchangeView({ phase: "preparing" }, "Camille")).toEqual({
      kind: "typing",
      label: "Camille répond…",
    });
    expect(
      agentExchangeView({ phase: "writing", requestId: "r", text: "Sa" }, "Camille"),
    ).toMatchObject({ kind: "streaming", text: "Sa" });
    expect(agentExchangeView({ phase: "failed", reason: "timeout" }, "Camille")).toMatchObject({
      kind: "failed",
      retryLabel: "Réessayer",
    });
    expect(
      agentExchangeView({ phase: "failed", reason: "not_saved", text: "Salut" }, "Camille"),
    ).toMatchObject({ retryLabel: "Enregistrer à nouveau", text: "Salut" });
  });

  it("bloque l'envoi d'un message vide, trop long, pendant une réponse ou sans accès", () => {
    const view = (text: string, patch = {}) =>
      agentComposerView({ text, name: "Camille", access, writing: false, ...patch });
    expect(view("Salut").canSend).toBe(true);
    expect(view("  ").canSend).toBe(false);
    expect(view("a".repeat(2001))).toMatchObject({
      canSend: false,
      counter: "1 caractère en trop",
    });
    expect(view("Salut", { writing: true }).canSend).toBe(false);
    expect(
      view("Salut", { access: { kind: "offline", reason: "L'ordinateur n'est pas relié." } }),
    ).toMatchObject({ disabled: true, canSend: false });
  });

  it("date les conversations et désigne celle en cours", () => {
    const at = Date.UTC(2026, 11, 20, 9, 0);
    const base = { id: "c", createdAt: at, updatedAt: at };
    expect(conversationLabel({ ...base, endedAt: null }, "UTC")).toBe(
      "Conversation en cours (20 déc. 2026, 09:00)",
    );
    expect(conversationLabel({ ...base, endedAt: at }, "UTC")).toBe(
      "Conversation du 20 déc. 2026, 09:00",
    );
  });
});
