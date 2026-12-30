import {
  MAX_AGENT_CHAT_HISTORY_MESSAGES,
  MAX_AGENT_CHAT_MESSAGE_LENGTH,
  MAX_AGENT_CHAT_TASKS,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { agentChatRequest } from "../../testing/agent-chat-fixtures";
import { parseAppCommand } from "./command-parser";

const command = (overrides: object = {}) =>
  JSON.stringify({ type: "agent.chat", ...agentChatRequest(), ...overrides });

describe("parseAppCommand : agent.chat", () => {
  it("traduit une commande valide et retire les champs superflus", () => {
    expect(parseAppCommand(command({ allowedTools: ["Bash"] }))).toEqual({
      ok: true,
      command: { kind: "chatWithAgent", request: agentChatRequest() },
    });
  });

  it.each([
    ["message vide", { message: "  " }],
    ["message trop long", { message: "a".repeat(MAX_AGENT_CHAT_MESSAGE_LENGTH + 1) }],
    ["agent absent", { agentId: "" }],
    ["profil invalide", { agent: { name: "Ada" } }],
    ["dossier absent", { workingDirectory: "" }],
    ["bureau invalide", { office: null }],
    ["modèle piégé", { model: "--dangerously-skip-permissions" }],
    ["auteur inconnu", { history: [{ author: "ceo", text: "x" }] }],
    [
      "historique trop long",
      { history: Array(MAX_AGENT_CHAT_HISTORY_MESSAGES + 1).fill({ author: "user", text: "x" }) },
    ],
    ["statut inconnu", { tasks: [{ title: "t", status: "perdu" }] }],
    [
      "trop de tâches",
      { tasks: Array(MAX_AGENT_CHAT_TASKS + 1).fill({ title: "t", status: "done" }) },
    ],
    ["résumé absent", { summary: 3 }],
  ])("refuse sans session : %s", (_label, overrides) => {
    expect(parseAppCommand(command(overrides))).toMatchObject({
      ok: true,
      command: { kind: "chatWithAgentInvalid", requestId: "m1" },
    });
  });

  it.each(["agent.chat", "agent.chat_cancel"])("%s sans requestId lisible : erreur", (type) => {
    expect(parseAppCommand(JSON.stringify({ type, requestId: 3 }))).toMatchObject({ ok: false });
  });

  it("traduit l'annulation", () => {
    expect(parseAppCommand(JSON.stringify({ type: "agent.chat_cancel", requestId: "m1" }))).toEqual(
      {
        ok: true,
        command: { kind: "cancelAgentChat", requestId: "m1" },
      },
    );
  });
});
