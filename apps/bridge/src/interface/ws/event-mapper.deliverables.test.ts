import type { TaskUsage } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { toBridgeEvent } from "./event-mapper";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.5,
  durationMs: 10,
  numTurns: 2,
};

const completed = {
  kind: "TaskCompleted" as const,
  taskId: "t1",
  agentId: "a1",
  attemptId: "at1",
  result: "fini",
  usage,
};

describe("toBridgeEvent — livrables (#124)", () => {
  it("TaskCompleted porte deliverables et deliverablesTruncated", () => {
    const deliverables = [
      { path: "a.md", title: "Plan", bytes: 12, origin: "declared" as const },
      { path: "b/c.html", title: "c.html", bytes: 3, origin: "created" as const },
    ];
    expect(toBridgeEvent({ ...completed, deliverables, deliverablesTruncated: true })).toEqual({
      type: "task.completed",
      taskId: "t1",
      agentId: "a1",
      attemptId: "at1",
      result: "fini",
      truncated: false,
      usage,
      deliverables,
      deliverablesTruncated: true,
    });
  });

  it("sans livrable : aucun champ ajouté", () => {
    const mapped = toBridgeEvent(completed);
    expect(mapped).not.toHaveProperty("deliverables");
    expect(mapped).not.toHaveProperty("deliverablesTruncated");
  });

  it("l'instantané rejoue les livrables des fins récentes", () => {
    const deliverables = [{ path: "a.md", title: "a.md", bytes: 1, origin: "created" as const }];
    const mapped = toBridgeEvent({
      kind: "SessionsSnapshot",
      capacity: 3,
      running: [],
      paused: [],
      finished: [{ ...completed, deliverables }],
    });
    expect(mapped).toMatchObject({
      type: "bridge.snapshot",
      finished: [{ type: "task.completed", deliverables }],
    });
  });

  it("morceau, échec (avec ou sans taille) et révélation", () => {
    expect(
      toBridgeEvent({
        kind: "DeliverableChunkSent",
        requestId: "r1",
        seq: 1,
        total: 2,
        bytes: 5,
        data: "QUJD",
      }),
    ).toEqual({
      type: "deliverable.chunk",
      requestId: "r1",
      seq: 1,
      total: 2,
      bytes: 5,
      data: "QUJD",
    });
    expect(
      toBridgeEvent({ kind: "DeliverableAccessFailed", requestId: "r1", reason: "sensitive" }),
    ).toEqual({ type: "deliverable.failed", requestId: "r1", reason: "sensitive" });
    expect(
      toBridgeEvent({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "too_large",
        bytes: 30_000_000,
      }),
    ).toEqual({
      type: "deliverable.failed",
      requestId: "r1",
      reason: "too_large",
      bytes: 30_000_000,
    });
    expect(toBridgeEvent({ kind: "DeliverableRevealed", requestId: "r1" })).toEqual({
      type: "deliverable.revealed",
      requestId: "r1",
    });
  });
});

describe("toBridgeEvent — échecs de compilation (#153)", () => {
  it("unsupported_import porte le module", () => {
    expect(
      toBridgeEvent({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "unsupported_import",
        module: "axios",
      }),
    ).toEqual({
      type: "deliverable.failed",
      requestId: "r1",
      reason: "unsupported_import",
      module: "axios",
    });
  });

  it("compile_error porte le message", () => {
    expect(
      toBridgeEvent({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "compile_error",
        message: "ligne 1, colonne 2 : x",
      }),
    ).toEqual({
      type: "deliverable.failed",
      requestId: "r1",
      reason: "compile_error",
      message: "ligne 1, colonne 2 : x",
    });
  });

  it("sans module ni message : aucun champ ajouté", () => {
    const mapped = toBridgeEvent({
      kind: "DeliverableAccessFailed",
      requestId: "r1",
      reason: "sensitive",
    });
    expect(mapped).not.toHaveProperty("module");
    expect(mapped).not.toHaveProperty("message");
  });
});
