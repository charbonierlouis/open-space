import { describe, expect, it } from "vitest";
import { isBridgeOffline, toAgentFlags } from "./to-scene-status";

const task = (agentId: string | null, status: "todo" | "in_progress" | "review" | "done") => ({
  agentId,
  status,
});

describe("toAgentFlags : les états tirés des tâches", () => {
  it("tâche en cours, résultat à relire", () => {
    expect(toAgentFlags([task("a", "in_progress"), task("b", "review")], false)).toEqual({
      a: { working: true },
      b: { toReview: true },
    });
  });

  it("en pause : seulement avec la limite atteinte et une tâche en attente", () => {
    expect(toAgentFlags([task("a", "todo")], true)).toEqual({ a: { paused: true } });
    expect(toAgentFlags([task("a", "todo")], false)).toEqual({});
    expect(toAgentFlags([task("a", "done")], true)).toEqual({});
  });

  it("ignore une tâche sans agent", () => {
    expect(toAgentFlags([task(null, "in_progress")], true)).toEqual({});
  });
});

describe("isBridgeOffline : l'ordinateur n'est plus relié", () => {
  it("connexion perdue ou refusée, y compris pendant une nouvelle tentative", () => {
    for (const status of ["disconnected", "rejected", "update_required"] as const) {
      expect(isBridgeOffline({ status, attempt: 1 }), status).toBe(true);
    }
    expect(isBridgeOffline({ status: "connecting", attempt: 2 }), "nouvelle tentative").toBe(true);
  });

  it("pas d'alerte au premier chargement, sans liaison demandée, ni une fois relié", () => {
    expect(isBridgeOffline({ status: "idle", attempt: 0 })).toBe(false);
    expect(isBridgeOffline({ status: "connecting", attempt: 0 })).toBe(false);
    expect(isBridgeOffline({ status: "connected", attempt: 0 })).toBe(false);
  });
});
