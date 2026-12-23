import type { BridgeEvent } from "@open-space/shared/contracts";
import { AGENT_QUESTIONS_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { formatEventLog } from "../log/event-log";
import { toBridgeEvent } from "./event-mapper";
import { adaptForProtocol } from "./protocol-compat";

const V32 = AGENT_QUESTIONS_PROTOCOL_VERSION;
const question = {
  type: "task.question",
  taskId: "t1",
  agentId: "a1",
  attemptId: "x1",
  question: "Postgres ou SQLite ?",
} as const satisfies BridgeEvent;
const failed = {
  type: "task.failed",
  taskId: "t2",
  agentId: "a1",
  attemptId: "x2",
  reason: "max_turns",
  message: "m",
} as const satisfies BridgeEvent;

describe("task.question sur le fil (#326)", () => {
  it("traduit l'événement de domaine, champ par champ", () => {
    expect(
      toBridgeEvent({
        kind: "TaskQuestionAsked",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        question: "Postgres ou SQLite ?",
      }),
    ).toEqual(question);
  });

  it("n'est émis qu'à partir de la v32", () => {
    expect(adaptForProtocol(question, V32)).toBe(question);
    expect(adaptForProtocol(question, V32 - 1)).toBeNull();
  });

  it("est retiré du rejeu pour un site plus ancien, sans toucher aux autres fins ni à l'original", () => {
    const snapshot: BridgeEvent = {
      type: "bridge.snapshot",
      capacity: 3,
      running: [],
      finished: [question, failed],
    };
    expect(adaptForProtocol(snapshot, V32)).toBe(snapshot);
    expect(adaptForProtocol(snapshot, V32 - 1)).toEqual({ ...snapshot, finished: [failed] });
    expect(snapshot.finished).toHaveLength(2);
  });

  it("le journal local ne reprend pas le texte de la question", () => {
    expect(formatEventLog(question)).toBe("[a1] task.question t1");
  });
});
