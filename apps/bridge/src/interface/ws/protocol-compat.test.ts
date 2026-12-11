import type { BridgeEvent } from "@open-space/shared/contracts";
import {
  CLAUDE_USAGE_PROTOCOL_VERSION,
  OAUTH_CONNECTION_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { adaptForProtocol } from "./protocol-compat";

const OLD = CLAUDE_USAGE_PROTOCOL_VERSION - 1;
const usage: BridgeEvent = { type: "claude.usage", usage: { status: "unknown" } };
const usageLimit: BridgeEvent = {
  type: "task.failed",
  taskId: "t1",
  agentId: "a1",
  attemptId: "x1",
  reason: "usage_limit",
  message: "limite d'utilisation atteinte",
};

describe("adaptForProtocol (#15)", () => {
  it("claude.usage : envoyé à la version 14, jamais à une version plus ancienne", () => {
    expect(adaptForProtocol(usage, CLAUDE_USAGE_PROTOCOL_VERSION)).toBe(usage);
    expect(adaptForProtocol(usage, OLD)).toBeNull();
  });

  it("task.failed usage_limit : intact en version 14, execution_error avant", () => {
    expect(adaptForProtocol(usageLimit, CLAUDE_USAGE_PROTOCOL_VERSION)).toBe(usageLimit);
    expect(adaptForProtocol(usageLimit, OLD)).toEqual({ ...usageLimit, reason: "execution_error" });
  });

  it("le rejeu de bridge.snapshot est converti fin par fin", () => {
    const snapshot: BridgeEvent = {
      type: "bridge.snapshot",
      capacity: 3,
      running: [],
      finished: [
        usageLimit as Extract<BridgeEvent, { type: "task.failed" }>,
        { ...usageLimit, taskId: "t2", reason: "max_turns" } as Extract<
          BridgeEvent,
          { type: "task.failed" }
        >,
      ],
    };
    expect(adaptForProtocol(snapshot, CLAUDE_USAGE_PROTOCOL_VERSION)).toBe(snapshot);
    const adapted = adaptForProtocol(snapshot, OLD);
    expect(adapted).toMatchObject({
      finished: [{ reason: "execution_error" }, { reason: "max_turns" }],
    });
    // L'événement d'origine (partagé entre connexions) n'est jamais modifié.
    expect(snapshot).toMatchObject({ finished: [{ reason: "usage_limit" }, {}] });
  });

  it("tout autre événement passe tel quel", () => {
    const other: BridgeEvent = { type: "bridge.heartbeat", timestamp: 1 };
    expect(adaptForProtocol(other, OLD)).toBe(other);
  });
});

describe("adaptForProtocol : connecting (#191)", () => {
  const OLD_OAUTH = OAUTH_CONNECTION_PROTOCOL_VERSION - 1;
  const connecting: BridgeEvent = {
    type: "tool.status",
    toolId: "slack",
    status: "connecting",
    message: "terminez la connexion dans votre navigateur",
  };

  it("tool.status : intact en v19, awaiting_local_approval avec le même message avant", () => {
    expect(adaptForProtocol(connecting, OAUTH_CONNECTION_PROTOCOL_VERSION)).toBe(connecting);
    expect(adaptForProtocol(connecting, OLD_OAUTH)).toEqual({
      ...connecting,
      status: "awaiting_local_approval",
    });
    expect(connecting).toMatchObject({ status: "connecting" });
  });

  it("un autre statut passe tel quel, à toute version", () => {
    const linked: BridgeEvent = { type: "tool.status", toolId: "slack", status: "linked" };
    expect(adaptForProtocol(linked, OLD_OAUTH)).toBe(linked);
    expect(adaptForProtocol(linked, 12)).toBe(linked);
  });

  it("tools.checked : chaque rapport connecting est converti", () => {
    const checked: BridgeEvent = {
      type: "tools.checked",
      tools: [
        { toolId: "slack", status: "connecting" },
        { toolId: "gh", status: "linked" },
      ],
    };
    expect(adaptForProtocol(checked, OLD_OAUTH)).toEqual({
      type: "tools.checked",
      tools: [
        { toolId: "slack", status: "awaiting_local_approval" },
        { toolId: "gh", status: "linked" },
      ],
    });
    expect(adaptForProtocol(checked, OAUTH_CONNECTION_PROTOCOL_VERSION)).toBe(checked);
  });

  it("task.started : unavailableTools converti, la tâche intacte", () => {
    const started: BridgeEvent = {
      type: "task.started",
      taskId: "t1",
      agentId: "a1",
      attemptId: "x1",
      unavailableTools: [{ toolId: "slack", status: "connecting", message: "m" }],
    };
    expect(adaptForProtocol(started, 12)).toEqual({
      ...started,
      unavailableTools: [{ toolId: "slack", status: "awaiting_local_approval", message: "m" }],
    });
  });

  it("une version antérieure à la 14 cumule les deux adaptations", () => {
    expect(adaptForProtocol(connecting, 13)).toMatchObject({ status: "awaiting_local_approval" });
    expect(adaptForProtocol(usage, 13)).toBeNull();
  });
});
