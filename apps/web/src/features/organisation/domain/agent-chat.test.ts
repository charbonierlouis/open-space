import { describe, expect, it } from "vitest";
import {
  agentChatAccess,
  composeAgentChatRequest,
  describeAgentChatFailure,
  taskDraftFromChat,
  workingOnNotice,
  type AgentChatContext,
} from "./agent-chat";

const context: AgentChatContext = {
  conversationId: "c-1",
  agent: { name: "Camille", role: "Développeuse", instructions: "Sois précise." },
  office: { name: "Studio" },
  workingDirectory: "/projets/site",
  tasks: [],
  history: [
    { author: "user", text: "Bonjour" },
    { author: "agent", text: "Bonjour !" },
    { author: "user", text: "Où est l'authentification ?" },
  ],
  summary: "",
  model: "sonnet",
};

describe("composeAgentChatRequest", () => {
  it("sépare le dernier message de l'utilisateur de l'historique", () => {
    const request = composeAgentChatRequest(context, { requestId: "r-1", agentId: "a-1" });
    expect(request?.message).toBe("Où est l'authentification ?");
    expect(request?.history).toEqual(context.history.slice(0, -1));
    expect(request).toMatchObject({ requestId: "r-1", agentId: "a-1", model: "sonnet" });
    expect(request).not.toHaveProperty("conversationId");
  });

  it("ne compose rien sans message de l'utilisateur en attente", () => {
    const ids = { requestId: "r-1", agentId: "a-1" };
    expect(composeAgentChatRequest({ ...context, history: [] }, ids)).toBeNull();
    expect(
      composeAgentChatRequest({ ...context, history: context.history.slice(0, 2) }, ids),
    ).toBeNull();
  });
});

describe("agentChatAccess", () => {
  const ready = { connected: true, protocolVersion: 33, hasProject: true };

  it("ouvre la discussion quand l'ordinateur est relié, à jour, et le bureau a un projet", () => {
    expect(agentChatAccess(ready)).toEqual({ kind: "available" });
  });

  it.each([
    [{ ...ready, connected: false }, "offline", "relié"],
    [{ ...ready, protocolVersion: 32 }, "outdated", "Mettez à jour l'assistant"],
    [{ ...ready, hasProject: false }, "no_project", "pas de projet"],
  ])("explique pourquoi elle est fermée (%#)", (state, kind, text) => {
    const access = agentChatAccess(state);
    expect(access.kind).toBe(kind);
    expect(access.kind !== "available" && access.reason).toContain(text);
  });
});

describe("describeAgentChatFailure", () => {
  it("nomme l'agent et dit que le délai est de 120 secondes", () => {
    expect(describeAgentChatFailure("timeout", "Camille")).toContain("120 secondes");
    expect(describeAgentChatFailure("agent_busy", "Camille")).toContain("Camille");
  });

  it("explique le plafond de discussions", () => {
    expect(describeAgentChatFailure("chat_limit", "Camille")).toContain("Trop de discussions");
  });
});

describe("workingOnNotice", () => {
  it("annonce la tâche en cours", () => {
    expect(workingOnNotice("Camille", [{ title: "La FAQ", status: "in_progress" }])).toBe(
      "Camille travaille sur « La FAQ ». Discuter n'interrompt pas sa tâche.",
    );
  });

  it("ne dit rien quand aucune tâche n'est en cours", () => {
    expect(workingOnNotice("Camille", [{ title: "La FAQ", status: "done" }])).toBeNull();
  });
});

describe("taskDraftFromChat", () => {
  const user = (content: string) => ({ author: "user" as const, content });
  const agent = (content: string) => ({ author: "agent" as const, content });

  it("prend le dernier message de l'utilisateur et la réponse qui le suit", () => {
    const messages = [user("Ancien"), agent("Vieux"), user("Corrige la FAQ"), agent("Voilà.")];
    expect(taskDraftFromChat(messages, "Camille")).toEqual({
      title: "Corrige la FAQ",
      description: "Demande :\nCorrige la FAQ\n\nRéponse de Camille :\nVoilà.",
      truncated: false,
    });
  });

  it("sans réponse, ne reprend pas celle d'une autre question", () => {
    expect(taskDraftFromChat([user("A"), agent("B"), user("C")], "Camille")?.description).toBe(
      "Demande :\nC",
    );
  });

  it("garde les caractères spéciaux et tient le titre sur une ligne", () => {
    const draft = taskDraftFromChat([user("  Ajoute <b>é</b> & « ça »\nvite  ")], "Camille");
    expect(draft?.title).toBe("Ajoute <b>é</b> & « ça » vite");
    expect(draft?.description).toContain("<b>é</b> & « ça »\nvite");
  });

  it("coupe aux limites du formulaire et le signale, sans casser un caractère", () => {
    const draft = taskDraftFromChat([user("abcd😀fghijklmnop")], "Camille", {
      title: 6,
      description: 16,
    });
    expect(draft).toEqual({ title: "abcd…", description: "Demande :\nabcd…", truncated: true });
  });

  it("sans message de l'utilisateur, rien à transformer", () => {
    expect(taskDraftFromChat([], "Camille")).toBeNull();
  });
});
