import { describe, expect, it } from "vitest";
import type { TaskFailure } from "@/features/organisation/domain/task";
import { isBridgeOffline, toAgentFlags } from "./to-scene-status";

const task = (
  agentId: string | null,
  status: "todo" | "in_progress" | "review" | "done",
  failure: TaskFailure | null = null,
) => ({ agentId, status, failure, officeId: "o1", pendingQuestion: null, pausedAt: null });

const offices = [{ id: "o1", workingDirectory: "/projet" }];
const flagsOf = (
  tasks: Parameters<typeof toAgentFlags>[0],
  usagePaused: boolean,
): ReturnType<typeof toAgentFlags> => toAgentFlags(tasks, offices, usagePaused);

describe("toAgentFlags : les états tirés des tâches", () => {
  it("tâche en cours, résultat à relire", () => {
    expect(flagsOf([task("a", "in_progress"), task("b", "review")], false)).toEqual({
      a: { working: true },
      b: { toReview: true },
    });
  });

  it("en pause : seulement avec la limite atteinte et une tâche en attente", () => {
    expect(flagsOf([task("a", "todo")], true)).toEqual({ a: { paused: true } });
    expect(flagsOf([task("a", "todo")], false)).toEqual({});
    expect(flagsOf([task("a", "done")], true)).toEqual({});
  });

  it("en pause : la tâche interrompue par la limite repartira seule", () => {
    const failure = { kind: "failed", reason: "usage_limit", message: "Limite" } as const;
    expect(flagsOf([task("a", "todo", failure)], true)).toEqual({ a: { paused: true } });
  });

  it("pas en pause : la tâche attend un « Relancer » (échec bloquant)", () => {
    const failure = { kind: "failed", reason: "max_turns", message: "Trop de tours" } as const;
    expect(flagsOf([task("a", "todo", failure)], true)).toEqual({});
  });

  it("pas en pause : le bureau n'a pas de projet, la tâche ne partira pas seule", () => {
    const noProject = [{ id: "o1", workingDirectory: "" }];
    expect(toAgentFlags([task("a", "todo")], noProject, true)).toEqual({});
  });

  it("une question en attente (#261) : l'agent a la main levée, il ne travaille pas ; levée à la réponse", () => {
    const pendingQuestion = { text: "Quoi ?", askedAt: 1, attemptId: "x" };
    const asking = { ...task("a", "in_progress"), pendingQuestion };
    expect(flagsOf([asking, { ...asking, agentId: "b" }], false)).toEqual({
      a: { question: true },
      b: { question: true },
    });
    expect(flagsOf([task("a", "todo")], false)).toEqual({});
  });

  it("ignore une tâche sans agent", () => {
    expect(flagsOf([task(null, "in_progress")], true)).toEqual({});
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

describe("toAgentFlags : les discussions en cours (#406)", () => {
  it("marque les agents qui répondent, en gardant leurs autres états", () => {
    expect(toAgentFlags([task("a", "review")], offices, false, ["a", "b"])).toEqual({
      a: { toReview: true, replying: true },
      b: { replying: true },
    });
  });
});
