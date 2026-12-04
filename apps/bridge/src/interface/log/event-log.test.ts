import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { formatEventLog } from "./event-log";

const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 1,
  numTurns: 1,
};

describe("formatEventLog — bridge.snapshot", () => {
  it("résume les effectifs sans contenu sensible (ni détail, ni résultat, ni message)", () => {
    const event: BridgeEvent = {
      type: "bridge.snapshot",
      capacity: 3,
      running: [
        {
          taskId: "t1",
          agentId: "a1",
          attemptId: "att",
          activity: "running_command",
          detail: "Exécute : cat ~/.ssh/id_rsa",
        },
      ],
      finished: [
        {
          type: "task.completed",
          taskId: "t0",
          agentId: "a2",
          attemptId: "old",
          result: "SECRET-RESULTAT",
          truncated: false,
          usage,
        },
        {
          type: "task.failed",
          taskId: "t8",
          agentId: "a3",
          attemptId: "old2",
          reason: "interrupted",
          message: "SECRET-MESSAGE",
        },
      ],
    };
    const line = formatEventLog(event);
    expect(line).toBe("[bridge] snapshot : 1 en cours (capacité 3), 2 fin(s) récente(s)");
    expect(line).not.toMatch(/SECRET|ssh/);
  });
});

describe("formatEventLog : bridge.paired", () => {
  it("n'écrit jamais le token dans le journal", () => {
    expect(formatEventLog({ type: "bridge.paired", token: "secret-token" })).toBeNull();
  });
});

describe("formatEventLog : décision du CEO", () => {
  it("journalise le début et l'issue, sans le texte du modèle", () => {
    expect(formatEventLog({ type: "ceo.thinking", requestId: "r1", taskId: "t1" })).toBe(
      "[ceo] thinking t1 (r1)",
    );
    const decided = formatEventLog({
      type: "ceo.decided",
      requestId: "r1",
      taskId: "t1",
      decision: { kind: "assign", agentId: "a1", reason: "SECRET-JUSTIFICATION" },
    });
    expect(decided).toBe("[ceo] decided t1 assign a1");
    expect(decided).not.toContain("SECRET");
    expect(
      formatEventLog({
        type: "ceo.decided",
        requestId: "r1",
        taskId: "t1",
        decision: { kind: "hire", suggestedRole: "Designer", reason: "SECRET" },
      }),
    ).toBe("[ceo] decided t1 hire");
    expect(
      formatEventLog({
        type: "ceo.failed",
        requestId: "r1",
        taskId: "t1",
        reason: "ceo_busy",
        message: "occupé",
      }),
    ).toBe("[ceo] failed t1 ceo_busy : occupé");
  });

  it("journalise tool.status : identifiant et état, jamais le message", () => {
    expect(
      formatEventLog({ type: "tool.status", toolId: "slack", status: "unreachable", message: "x" }),
    ).toBe("[tools] tool.status slack unreachable");
  });

  it("neutralise les séquences de contrôle venues de la page (identifiant d'agent, d'outil)", () => {
    const hostile = "x\u001b[3A\u001b[2K";
    const lines = [
      formatEventLog({ type: "task.started", agentId: hostile, taskId: "t1", attemptId: "at-1" }),
      formatEventLog({ type: "tool.status", toolId: hostile, status: "invalid" }),
      formatEventLog({ type: "error", agentId: hostile, message: "m" }),
    ];
    for (const line of lines) {
      expect(line).not.toBeNull();
      expect(line).not.toContain("\u001b");
      expect(line).toContain("[U+001B]");
    }
  });
});
