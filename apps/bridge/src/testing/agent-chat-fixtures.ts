import type { AgentChatRequest } from "../domain/agent-chat/agent-chat-request";

/** Demande de discussion valide ; `overrides` remplace des champs. */
export function agentChatRequest(overrides: Partial<AgentChatRequest> = {}): AgentChatRequest {
  return {
    requestId: "m1",
    agentId: "a1",
    agent: { name: "Ada", role: "Développeuse front", instructions: "Sois précise." },
    office: { name: "Atelier" },
    workingDirectory: "projet",
    tasks: [{ title: "Corriger le bouton", status: "done", result: "Fait." }],
    history: [{ author: "user", text: "Bonjour" }],
    summary: "",
    message: "Où est gérée l'authentification ?",
    model: "",
    ...overrides,
  };
}
