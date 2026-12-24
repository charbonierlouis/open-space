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

describe("livrables dans task.completed (#124)", () => {
  const report = { path: "docs/plan.md", title: "Plan", bytes: 12, origin: "created" };

  it("sans livrables : pas de champ", () => {
    expect(lifecycle()).not.toHaveProperty("deliverables");
  });

  it("accepte deliverables et deliverablesTruncated (sinon 422 pour toute fin de tâche)", () => {
    expect(bridgeEventSchema.safeParse({ ...completed, deliverables: [report] }).success).toBe(
      true,
    );
    expect(
      bridgeEventSchema.safeParse({
        ...completed,
        deliverables: [],
        deliverablesTruncated: true,
      }).success,
    ).toBe(true);
  });

  it("transmet les entrées brutes au domaine, qui les revalide (une entrée douteuse ne refuse pas l'événement)", () => {
    const doubtful = { path: "../x", title: 3 };
    expect(lifecycle({ deliverables: [report, doubtful, "x"] })).toMatchObject({
      type: "completed",
      deliverables: [report, doubtful, "x"],
    });
  });

  it("refuse une liste qui n'en est pas une, ou un indicateur qui n'est pas booléen", () => {
    expect(bridgeEventSchema.safeParse({ ...completed, deliverables: "x" }).success).toBe(false);
    expect(
      bridgeEventSchema.safeParse({ ...completed, deliverablesTruncated: "oui" }).success,
    ).toBe(false);
  });

  it("le contenu ne transite jamais : tout champ de contenu au niveau de l'événement est refusé", () => {
    for (const field of ["content", "deliverableContent", "files", "data"]) {
      expect(bridgeEventSchema.safeParse({ ...completed, [field]: "secret" }).success, field).toBe(
        false,
      );
    }
  });
});

describe("Claude non connecté (#216)", () => {
  it("accepte task.failed not_signed_in et le traduit en événement du domaine", () => {
    const parsed = bridgeEventSchema.safeParse({
      type: "task.failed",
      taskId: ID,
      agentId: ID,
      attemptId: ID,
      reason: "not_signed_in",
      message: "Claude n'est pas connecté sur cet ordinateur",
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && toLifecycleEvent(parsed.data)).toMatchObject({
      type: "failed",
      reason: "not_signed_in",
    });
  });
});

describe("limite d'utilisation (#15)", () => {
  const failed = {
    type: "task.failed",
    taskId: ID,
    agentId: ID,
    attemptId: ID,
    reason: "usage_limit",
    message: "limite atteinte",
  };

  it("accepte task.failed usage_limit et le traduit en événement du domaine", () => {
    const parsed = bridgeEventSchema.safeParse(failed);
    expect(parsed.success).toBe(true);
    expect(parsed.success && toLifecycleEvent(parsed.data)).toMatchObject({
      type: "failed",
      reason: "usage_limit",
    });
  });
});

describe("commande invalide (#464)", () => {
  it("accepte le motif du site sur un refus et le transmet au domaine", () => {
    const parsed = bridgeEventSchema.safeParse({
      type: "task.rejected",
      taskId: ID,
      agentId: ID,
      attemptId: ID,
      reason: "invalid_command",
      message: "prompt requis",
    });
    expect(parsed.success && toLifecycleEvent(parsed.data)).toMatchObject({
      type: "rejected",
      reason: "invalid_command",
    });
  });
});
