import { describe, expect, it } from "vitest";
import { MAX_PERMISSION_MESSAGE_LENGTH } from "@open-space/shared";
import { parseAppCommand } from "./validation";

const AGENT = {
  id: "a1",
  name: "Ada",
  systemPrompt: "Tu es développeuse.",
  allowedTools: ["Read", "Edit"],
  toolApproval: "auto_read_only",
  model: "",
};
const ASSIGN = {
  type: "task.assign",
  taskId: "t",
  agent: AGENT,
  workingDirectory: "projet",
  prompt: "p",
};

describe("parseAppCommand", () => {
  it("accepte les commandes valides", () => {
    const commands = [
      { type: "app.hello", protocolVersion: 1, token: "t" },
      { type: "app.hello", protocolVersion: 1, token: "" },
      {
        type: "task.assign",
        taskId: "t1",
        agent: AGENT,
        workingDirectory: "projet",
        prompt: "fais ceci",
      },
      { type: "agent.interrupt", agentId: "a1" },
      { type: "permission.response", requestId: "r1", allow: false },
      { type: "permission.response", requestId: "r1", allow: false, message: "pas en prod" },
      {
        type: "task.assign",
        taskId: "t2",
        agent: { ...AGENT, toolApproval: "ask_always" },
        workingDirectory: "p",
        prompt: "x",
      },
    ];
    for (const command of commands) {
      expect(parseAppCommand(JSON.stringify(command))).toEqual({ ok: true, command });
    }
  });

  it("retire les champs superflus", () => {
    const result = parseAppCommand(JSON.stringify({ type: "agent.interrupt", agentId: "a", x: 1 }));
    expect(result).toEqual({ ok: true, command: { type: "agent.interrupt", agentId: "a" } });
  });

  it("retire les champs superflus de la config d'agent", () => {
    const result = parseAppCommand(
      JSON.stringify({ ...ASSIGN, agent: { ...AGENT, role: "dev", officeId: "o1" } }),
    );
    expect(result).toEqual({ ok: true, command: ASSIGN });
  });

  it("refuse un JSON cassé", () => {
    expect(parseAppCommand("{pas du json")).toEqual({ ok: false, error: "JSON invalide" });
  });

  it.each(["null", "42", '"texte"', "[]", "true"])("refuse un message non objet : %s", (raw) => {
    expect(parseAppCommand(raw).ok).toBe(false);
  });

  it("refuse un type inconnu ou absent", () => {
    expect(parseAppCommand('{"type":"rm.rf"}').ok).toBe(false);
    expect(parseAppCommand("{}").ok).toBe(false);
    expect(parseAppCommand('{"type":42}').ok).toBe(false);
    // Un type de l'autre sens (événement du bridge) n'est pas une commande.
    expect(parseAppCommand('{"type":"bridge.hello"}').ok).toBe(false);
  });

  it.each([
    { type: "app.hello", token: "t" },
    { type: "app.hello", protocolVersion: "1", token: "t" },
    { type: "app.hello", protocolVersion: 1 },
    { type: "app.hello", protocolVersion: 1, token: 5 },
    // Ancienne forme (protocole v1).
    { type: "task.assign", taskId: "t", agentId: "a", prompt: "p" },
    { ...ASSIGN, prompt: "" },
    { ...ASSIGN, taskId: 1 },
    { ...ASSIGN, workingDirectory: "" },
    { ...ASSIGN, workingDirectory: undefined },
    { ...ASSIGN, agent: undefined },
    { ...ASSIGN, agent: { ...AGENT, id: "" } },
    { ...ASSIGN, agent: { ...AGENT, systemPrompt: 1 } },
    { ...ASSIGN, agent: { ...AGENT, model: undefined } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: "Read" } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Read", ""] } },
    { ...ASSIGN, agent: { ...AGENT, model: "--dangerous" } },
    { ...ASSIGN, agent: { ...AGENT, model: "a b" } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Bash(*)"] } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Write(/**)"] } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Read,Write"] } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["-Read"] } },
    { ...ASSIGN, agent: { ...AGENT, toolApproval: undefined } },
    { ...ASSIGN, agent: { ...AGENT, toolApproval: "allow_all" } },
    { ...ASSIGN, agent: { ...AGENT, toolApproval: "toString" } },
    { type: "agent.interrupt" },
    { type: "agent.interrupt", agentId: "" },
    { type: "permission.response", requestId: "r" },
    { type: "permission.response", requestId: "r", allow: "true" },
    { type: "permission.response", allow: true },
    { type: "permission.response", requestId: "r", allow: false, message: 42 },
  ])("refuse des champs manquants ou mal typés : %j", (command) => {
    expect(parseAppCommand(JSON.stringify(command)).ok).toBe(false);
  });
});

describe("parseAppCommand : permission.response", () => {
  it("coupe un message trop long et retire un message vide", () => {
    const long = parseAppCommand(
      JSON.stringify({
        type: "permission.response",
        requestId: "r",
        allow: false,
        message: "x".repeat(MAX_PERMISSION_MESSAGE_LENGTH + 10),
      }),
    );
    expect(long).toMatchObject({
      ok: true,
      command: { message: "x".repeat(MAX_PERMISSION_MESSAGE_LENGTH) },
    });
    const empty = parseAppCommand(
      JSON.stringify({ type: "permission.response", requestId: "r", allow: true, message: "" }),
    );
    expect(empty).toEqual({
      ok: true,
      command: { type: "permission.response", requestId: "r", allow: true },
    });
  });
});

describe("parseAppCommand : modèle et outils valides", () => {
  it.each([
    "",
    "claude-sonnet-4-5",
    "claude-opus-4-1-20250805",
    "sonnet",
    "anthropic.claude:v1[1m]",
  ])("accepte le modèle %j", (model) => {
    expect(parseAppCommand(JSON.stringify({ ...ASSIGN, agent: { ...AGENT, model } })).ok).toBe(
      true,
    );
  });
  it("accepte des noms d'outils simples", () => {
    const agent = { ...AGENT, allowedTools: ["Read", "Bash", "mcp__srv__tool"] };
    expect(parseAppCommand(JSON.stringify({ ...ASSIGN, agent })).ok).toBe(true);
  });
});
