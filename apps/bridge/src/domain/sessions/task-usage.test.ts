import type { TaskUsage } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { followingTurn } from "./task-usage";

const usage = (n: number, costUsd: number): TaskUsage => ({
  inputTokens: n,
  outputTokens: n,
  cacheReadInputTokens: n,
  cacheCreationInputTokens: n,
  durationMs: n,
  numTurns: n,
  costUsd,
});

describe("followingTurn (#420)", () => {
  it("un seul tour : la consommation du moteur, inchangée", () => {
    const only = usage(1, 0.1);
    expect(followingTurn(undefined, only)).toBe(only);
  });

  it("additionne les tours sans compter deux fois le coût, déjà cumulé par le moteur", () => {
    expect(followingTurn(usage(1, 0.1), usage(2, 0.3))).toEqual(usage(3, 0.3));
  });
});
