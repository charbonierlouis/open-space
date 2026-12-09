import { CEO_DECISION_TIMEOUT_MS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { CeoRequest } from "../domain/ceo/ceo-request";
import { FakeCeoDecider } from "../testing/fake-ceo-decider";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { CEO_ABANDON_GRACE_MS, DecideCeo } from "./decide-ceo";

const member = (agentId: string) => ({
  agentId,
  name: agentId,
  role: "Dév",
  officeId: "o1",
  officeName: "Studio",
  project: "web",
  busy: false,
});

const request = (requestId = "r1"): CeoRequest => ({
  requestId,
  task: { id: "t1", title: "Corriger le bouton", description: "" },
  team: [member("a1"), member("a2")],
  model: "",
});

function setup() {
  const decider = new FakeCeoDecider();
  const publisher = new RecordingEventPublisher();
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const decide = new DecideCeo({ decider, publisher, scheduler, logger });
  return { decider, publisher, scheduler, logger, decide };
}

/** Laisse passer les micro-tâches en attente (promesses chaînées). */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("DecideCeo", () => {
  it("émet ceo.thinking puis exactement un CeoDecided, avec l'usage", async () => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request());
    expect(publisher.events).toEqual([{ kind: "CeoThinking", requestId: "r1", taskId: "t1" }]);
    const usage = {
      inputTokens: 1,
      outputTokens: 2,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0.01,
      durationMs: 5,
      numTurns: 1,
    };
    decider.calls[0]!.resolve({
      raw: { kind: "assign", agentId: "a1", reason: "Front" },
      usage,
    });
    await done;
    expect(publisher.labels()).toEqual(["CeoThinking", "CeoDecided"]);
    expect(publisher.events[1]).toEqual({
      kind: "CeoDecided",
      requestId: "r1",
      taskId: "t1",
      decision: { kind: "assign", agentId: "a1", reason: "Front" },
      usage,
    });
  });

  it("omet l'usage quand le SDK n'en fournit pas", async () => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request());
    decider.calls[0]!.resolve({
      raw: { kind: "hire", suggestedRole: "Designer", reason: "Aucun" },
    });
    await done;
    expect(publisher.events[1]).not.toHaveProperty("usage");
  });

  it("transmet la demande et un signal au décideur", () => {
    const { decider, decide } = setup();
    void decide.execute(request());
    expect(decider.calls[0]!.request).toEqual(request());
    expect(decider.calls[0]!.signal.aborted).toBe(false);
  });

  it("réponse hors schéma : invalid_decision sans reprendre la réponse brute", async () => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request());
    decider.calls[0]!.resolve({ raw: { kind: "assign", agentId: "SECRET", reason: "x" } });
    await done;
    expect(publisher.labels()).toEqual(["CeoThinking", "CeoFailed"]);
    const failed = publisher.ofKind("CeoFailed")[0]!;
    expect(failed.reason).toBe("invalid_decision");
    expect(failed.message).not.toContain("SECRET");
  });

  it("réponse absente : invalid_decision", async () => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request());
    decider.calls[0]!.resolve({ raw: undefined });
    await done;
    expect(publisher.ofKind("CeoFailed")[0]!.reason).toBe("invalid_decision");
  });

  it("erreur d'exécution : execution_error, message fixe, cause journalisée", async () => {
    const { decider, publisher, logger, decide } = setup();
    const done = decide.execute(request());
    const cause = new Error("jeton sk-secret expiré");
    decider.calls[0]!.reject(cause);
    await done;
    const failed = publisher.ofKind("CeoFailed")[0]!;
    expect(failed.reason).toBe("execution_error");
    expect(failed.message).not.toContain("sk-secret");
    expect(logger.errors).toHaveLength(1);
    expect(logger.causes[0]).toBe(cause);
  });

  it("délai dépassé : timeout, session arrêtée, réponse tardive ignorée", async () => {
    const { decider, publisher, scheduler, decide } = setup();
    const done = decide.execute(request());
    expect(scheduler.pendingDelays).toEqual([CEO_DECISION_TIMEOUT_MS]);
    scheduler.fireAll();
    await done;
    expect(decider.calls[0]!.signal.aborted).toBe(true);
    decider.calls[0]!.resolve({ raw: { kind: "hire", suggestedRole: "X", reason: "y" } });
    await flush();
    expect(publisher.labels()).toEqual(["CeoThinking", "CeoFailed"]);
    expect(publisher.ofKind("CeoFailed")[0]!.reason).toBe("timeout");
  });

  it("après un timeout, garde le verrou tant que la session abandonnée n'est pas terminée", async () => {
    const { decider, publisher, scheduler, decide } = setup();
    const done = decide.execute(request("r1"));
    scheduler.fireAll();
    await done;
    await decide.execute(request("r2"));
    expect(decider.calls).toHaveLength(1);
    expect(publisher.ofKind("CeoFailed").map((e) => e.reason)).toEqual(["timeout", "ceo_busy"]);
    decider.calls[0]!.reject(new Error("fermée"));
    await flush();
    void decide.execute(request("r3"));
    expect(decider.calls).toHaveLength(2);
  });

  it("après un timeout, libère le verrou au plus tard CEO_ABANDON_GRACE_MS après l'abandon", async () => {
    const { decider, scheduler, decide } = setup();
    const done = decide.execute(request("r1"));
    scheduler.fireAll();
    await done;
    expect(scheduler.pendingDelays).toEqual([CEO_ABANDON_GRACE_MS]);
    expect(CEO_ABANDON_GRACE_MS).toBe(10_000);
    scheduler.fireAll();
    void decide.execute(request("r2"));
    expect(decider.calls).toHaveLength(2);
  });

  it("la fin de la session abandonnée annule le plafond et ne libère pas le verrou d'une décision suivante", async () => {
    const { decider, scheduler, decide } = setup();
    const done = decide.execute(request("r1"));
    scheduler.fireAll();
    await done;
    decider.calls[0]!.resolve({ raw: {} });
    await flush();
    expect(scheduler.pendingDelays).toEqual([]);
    void decide.execute(request("r2"));
    scheduler.fireAll();
    void decide.execute(request("r3"));
    expect(decider.calls).toHaveLength(2);
  });

  it("annule la minuterie quand la décision aboutit", async () => {
    const { decider, scheduler, decide } = setup();
    const done = decide.execute(request());
    decider.calls[0]!.resolve({ raw: { kind: "hire", suggestedRole: "X", reason: "y" } });
    await done;
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("une seule décision à la fois : ceo_busy sans ceo.thinking", async () => {
    const { decider, publisher, decide } = setup();
    const first = decide.execute(request("r1"));
    await decide.execute(request("r2"));
    expect(decider.calls).toHaveLength(1);
    expect(publisher.events[1]).toEqual({
      kind: "CeoFailed",
      requestId: "r2",
      taskId: "t1",
      reason: "ceo_busy",
      message: expect.any(String),
    });
    expect(publisher.labels()).toEqual(["CeoThinking", "CeoFailed"]);
    decider.calls[0]!.resolve({ raw: { kind: "hire", suggestedRole: "X", reason: "y" } });
    await first;
  });

  it("libère le verrou après une fin (succès, échec) : une nouvelle décision démarre", async () => {
    const { decider, decide } = setup();
    const first = decide.execute(request("r1"));
    decider.calls[0]!.reject(new Error("boom"));
    await first;
    void decide.execute(request("r2"));
    expect(decider.calls).toHaveLength(2);
  });

  it("un décideur qui lève de façon synchrone donne execution_error", async () => {
    const { publisher, scheduler, logger } = setup();
    const decide = new DecideCeo({
      decider: {
        decide: () => {
          throw new Error("sync");
        },
      },
      publisher,
      scheduler,
      logger,
    });
    await decide.execute(request());
    expect(publisher.ofKind("CeoFailed")[0]!.reason).toBe("execution_error");
  });

  it("reject : invalid_request sans ceo.thinking et sans session", () => {
    const { decider, publisher, decide } = setup();
    decide.reject("r9", "t9", "équipe trop grande");
    expect(publisher.events).toEqual([
      {
        kind: "CeoFailed",
        requestId: "r9",
        taskId: "t9",
        reason: "invalid_request",
        message: "équipe trop grande",
      },
    ]);
    expect(decider.calls).toHaveLength(0);
  });

  it("abort : arrête la session en cours et termine par execution_error", async () => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request());
    decide.abort();
    await done;
    expect(decider.calls[0]!.signal.aborted).toBe(true);
    expect(publisher.ofKind("CeoFailed")[0]!.reason).toBe("execution_error");
  });

  it("abort sans décision en cours : sans effet", () => {
    const { publisher, decide } = setup();
    decide.abort();
    expect(publisher.events).toEqual([]);
  });
});

describe("DecideCeo.busy (#81)", () => {
  it("vrai pendant une décision, faux avant et après", async () => {
    const { decider, decide } = setup();
    expect(decide.busy).toBe(false);
    const done = decide.execute(request());
    expect(decide.busy).toBe(true);
    decider.calls[0]!.resolve({ raw: { kind: "assign", agentId: "a1", reason: "Front" } });
    await done;
    await flush();
    expect(decide.busy).toBe(false);
  });
});
