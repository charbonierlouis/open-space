import type { BridgeEvent } from "@open-space/shared/contracts";
import {
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CLAUDE_USAGE_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { adaptForProtocol } from "./protocol-compat";

const OLD = CLAUDE_LOGIN_PROTOCOL_VERSION - 1;
const MESSAGE = "Claude n'est pas connecté sur cet ordinateur";

const taskFailed = {
  type: "task.failed",
  taskId: "t1",
  agentId: "a1",
  attemptId: "x1",
  reason: "not_signed_in",
  message: MESSAGE,
} as const satisfies BridgeEvent;

describe("adaptForProtocol : not_signed_in (#216)", () => {
  it("task.failed : intact en v25, execution_error (même message) avant", () => {
    expect(adaptForProtocol(taskFailed, CLAUDE_LOGIN_PROTOCOL_VERSION)).toBe(taskFailed);
    expect(adaptForProtocol(taskFailed, OLD)).toEqual({
      ...taskFailed,
      reason: "execution_error",
    });
    expect(taskFailed.reason).toBe("not_signed_in");
  });

  it("combine avec usage_limit : une version très ancienne remplace aussi not_signed_in", () => {
    const usage = { ...taskFailed, reason: "usage_limit" } as BridgeEvent;
    expect(adaptForProtocol(usage, CLAUDE_USAGE_PROTOCOL_VERSION - 1)).toMatchObject({
      reason: "execution_error",
    });
    expect(adaptForProtocol(taskFailed, CLAUDE_USAGE_PROTOCOL_VERSION - 1)).toMatchObject({
      reason: "execution_error",
    });
  });

  it("ceo.failed : execution_error avant la v25", () => {
    const event: BridgeEvent = {
      type: "ceo.failed",
      requestId: "r1",
      taskId: "t1",
      reason: "not_signed_in",
      message: MESSAGE,
    };
    expect(adaptForProtocol(event, CLAUDE_LOGIN_PROTOCOL_VERSION)).toBe(event);
    expect(adaptForProtocol(event, OLD)).toEqual({ ...event, reason: "execution_error" });
  });

  it("ceo.chat_failed : execution_error avant la v25", () => {
    const event: BridgeEvent = {
      type: "ceo.chat_failed",
      requestId: "r1",
      reason: "not_signed_in",
      message: MESSAGE,
    };
    expect(adaptForProtocol(event, CLAUDE_LOGIN_PROTOCOL_VERSION)).toBe(event);
    expect(adaptForProtocol(event, OLD)).toEqual({ ...event, reason: "execution_error" });
  });

  it("le rejeu de bridge.snapshot est converti, sans modifier l'original", () => {
    const snapshot: BridgeEvent = {
      type: "bridge.snapshot",
      capacity: 3,
      running: [],
      finished: [taskFailed, { ...taskFailed, taskId: "t2", reason: "max_turns" }],
    };
    expect(adaptForProtocol(snapshot, CLAUDE_LOGIN_PROTOCOL_VERSION)).toBe(snapshot);
    expect(adaptForProtocol(snapshot, OLD)).toMatchObject({
      finished: [{ reason: "execution_error" }, { reason: "max_turns" }],
    });
    expect(snapshot).toMatchObject({ finished: [{ reason: "not_signed_in" }, {}] });
  });

  it("une raison inchangée passe telle quelle, même événement", () => {
    const other: BridgeEvent = {
      type: "ceo.chat_failed",
      requestId: "r1",
      reason: "timeout",
      message: "m",
    };
    expect(adaptForProtocol(other, OLD)).toBe(other);
  });
});
