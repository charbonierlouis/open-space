import { MISSING_VERDICT_COMMENT } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { bridgeEventSchema, toLifecycleEvent } from "./lifecycle-event";

const ID = "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";
const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.5,
  durationMs: 6,
  numTurns: 7,
};
const completed = {
  type: "task.completed",
  taskId: ID,
  agentId: ID,
  attemptId: ID,
  result: "r",
  truncated: false,
  usage,
};
const lifecycle = (extra: Record<string, unknown> = {}) =>
  toLifecycleEvent(bridgeEventSchema.parse({ ...completed, ...extra }));

describe("verdict d'étape dans task.completed", () => {
  it("sans verdict : pas de champ verdict", () => {
    expect(lifecycle()).not.toHaveProperty("verdict");
  });

  it("verdict bien formé : transmis à l'événement du domaine", () => {
    const verdict = { outcome: "ko", comment: "À corriger.", missing: false };
    expect(lifecycle({ verdict })).toMatchObject({ type: "completed", verdict });
  });

  it.each([
    ["issue inconnue", { outcome: "peut-être", comment: "c", missing: false }],
    ["ok manquant", { outcome: "ok", comment: "c", missing: true }],
    ["non objet", 12],
    ["commentaire trop long", { outcome: "ko", comment: "x".repeat(4_001), missing: false }],
  ])("verdict mal formé (%s) : KO manquant, jamais un OK", (_name, verdict) => {
    expect(lifecycle({ verdict })).toMatchObject({
      verdict: { outcome: "ko", comment: MISSING_VERDICT_COMMENT, missing: true },
    });
  });
});
