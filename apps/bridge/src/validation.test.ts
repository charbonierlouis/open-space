import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./validation";

describe("parseAppCommand", () => {
  it("accepte les commandes valides", () => {
    const commands = [
      { type: "app.hello", protocolVersion: 1, token: "t" },
      { type: "app.hello", protocolVersion: 1, token: "" },
      { type: "task.assign", taskId: "t1", agentId: "a1", prompt: "fais ceci" },
      { type: "agent.interrupt", agentId: "a1" },
      { type: "permission.response", requestId: "r1", allow: false },
    ];
    for (const command of commands) {
      expect(parseAppCommand(JSON.stringify(command))).toEqual({ ok: true, command });
    }
  });

  it("retire les champs superflus", () => {
    const result = parseAppCommand(JSON.stringify({ type: "agent.interrupt", agentId: "a", x: 1 }));
    expect(result).toEqual({ ok: true, command: { type: "agent.interrupt", agentId: "a" } });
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
    { type: "task.assign", taskId: "t", agentId: "a" },
    { type: "task.assign", taskId: "t", agentId: "a", prompt: "" },
    { type: "task.assign", taskId: 1, agentId: "a", prompt: "p" },
    { type: "agent.interrupt" },
    { type: "agent.interrupt", agentId: "" },
    { type: "permission.response", requestId: "r" },
    { type: "permission.response", requestId: "r", allow: "true" },
    { type: "permission.response", allow: true },
  ])("refuse des champs manquants ou mal typés : %j", (command) => {
    expect(parseAppCommand(JSON.stringify(command)).ok).toBe(false);
  });
});
