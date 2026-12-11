import { MAX_TOOL_PROBES_PER_WINDOW, TOOL_PROBE_WINDOW_MS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { MAX_CONCURRENT_PROBES_PER_BRIDGE, ProbeBudget } from "./probe-budget";

describe("ProbeBudget", () => {
  it("au plus MAX_TOOL_PROBES_PER_WINDOW sondes par fenêtre glissante", () => {
    const budget = new ProbeBudget();
    for (let i = 0; i < MAX_TOOL_PROBES_PER_WINDOW; i += 1) {
      expect(budget.tryStart(1_000 + i)).toBe(true);
      budget.finish();
    }
    expect(budget.tryStart(2_000)).toBe(false);
  });

  it("la fenêtre glisse : une place se libère quand la plus ancienne sonde en sort", () => {
    const budget = new ProbeBudget();
    for (let i = 0; i < MAX_TOOL_PROBES_PER_WINDOW; i += 1) {
      expect(budget.tryStart(i * 100)).toBe(true);
      budget.finish();
    }
    expect(budget.tryStart(TOOL_PROBE_WINDOW_MS - 1)).toBe(false);
    expect(budget.tryStart(TOOL_PROBE_WINDOW_MS)).toBe(true);
    budget.finish();
    expect(budget.tryStart(TOOL_PROBE_WINDOW_MS + 50)).toBe(false);
    expect(budget.tryStart(TOOL_PROBE_WINDOW_MS + 100)).toBe(true);
  });

  it("une seule sonde en cours", () => {
    const budget = new ProbeBudget();
    expect(budget.tryStart(0)).toBe(true);
    expect(budget.tryStart(1)).toBe(false);
    budget.finish();
    expect(budget.tryStart(2)).toBe(true);
  });

  it("un refus ne consomme rien", () => {
    const budget = new ProbeBudget();
    expect(budget.tryStart(0)).toBe(true);
    for (let i = 0; i < 50; i += 1) expect(budget.tryStart(1 + i)).toBe(false);
    budget.finish();
    for (let i = 1; i < MAX_TOOL_PROBES_PER_WINDOW; i += 1) {
      expect(budget.tryStart(100 + i)).toBe(true);
      budget.finish();
    }
  });

  it("4 sondes en cours au plus pour tout le bridge", () => {
    expect(MAX_CONCURRENT_PROBES_PER_BRIDGE).toBe(4);
  });
});
