import type { AgentActionOutcome } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { AnswerAgentAction } from "./answer-agent-action";
import type { AgentActionApi, AgentActionLink, AgentActionRequest } from "./agent-action-link";
import type { CompanyApiFailure } from "./company-api";
import { err, ok, type Result } from "../domain/result";

const REQUEST: AgentActionRequest = {
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { kind: "create_task", title: "Relire", agentId: "agent-2" },
};

const DONE: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_task", taskId: "t2", taskStatus: "todo", officeId: "o" },
};

class FakeLink implements AgentActionLink {
  readonly replies: Array<{ requestId: string; outcome: AgentActionOutcome }> = [];
  open = true;
  private listener: ((request: AgentActionRequest) => void) | null = null;
  subscribe(listener: (request: AgentActionRequest) => void): () => void {
    this.listener = listener;
    return () => {
      this.listener = null;
    };
  }
  reply(requestId: string, outcome: AgentActionOutcome): boolean {
    if (!this.open) return false;
    this.replies.push({ requestId, outcome });
    return true;
  }
  receive(request: AgentActionRequest): void {
    this.listener?.(request);
  }
  get subscribed(): boolean {
    return this.listener !== null;
  }
}

class FakeApi implements AgentActionApi {
  readonly calls: AgentActionRequest[] = [];
  next: Result<AgentActionOutcome, CompanyApiFailure> = ok(DONE);
  gate: Promise<void> | null = null;
  async perform(request: AgentActionRequest) {
    this.calls.push(request);
    if (this.gate) await this.gate;
    return this.next;
  }
}

/** Laisse les promesses en attente se résoudre (aucune horloge : tout est en mémoire). */
const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

function setup() {
  const link = new FakeLink();
  const api = new FakeApi();
  let created = 0;
  let workflows = 0;
  const useCase = new AnswerAgentAction(
    link,
    api,
    () => {
      created += 1;
    },
    () => {
      workflows += 1;
    },
  );
  return { link, api, useCase, created: () => created, workflows: () => workflows };
}

describe("AnswerAgentAction", () => {
  it("appelle la route avec la demande et renvoie l'issue telle quelle au bridge", async () => {
    const { link, api, useCase } = setup();
    useCase.start();
    link.receive(REQUEST);
    await flush();
    expect(api.calls).toEqual([REQUEST]);
    expect(link.replies).toEqual([{ requestId: "req-1", outcome: DONE }]);
  });

  it("recharge le tableau quand une tâche est créée, pas pour un refus", async () => {
    const { link, api, useCase, created } = setup();
    useCase.start();
    link.receive(REQUEST);
    await flush();
    expect(created()).toBe(1);
    api.next = ok({ status: "refused", code: "budget_exhausted", message: "Budget épuisé." });
    link.receive({ ...REQUEST, requestId: "req-2" });
    await flush();
    expect(created()).toBe(1);
    expect(link.replies[1]?.outcome).toEqual({
      status: "refused",
      code: "budget_exhausted",
      message: "Budget épuisé.",
    });
  });

  it.each<[string, CompanyApiFailure]>([
    ["réseau ou 5xx", { kind: "unavailable" }],
    ["session expirée", { kind: "unauthenticated" }],
    ["refus 400", { kind: "rejected", code: "x", message: "m" }],
  ])("un appel en échec (%s) devient refused/unavailable avec un message", async (_n, failure) => {
    const { link, api, useCase } = setup();
    api.next = err(failure);
    useCase.start();
    link.receive(REQUEST);
    await flush();
    const outcome = link.replies[0]?.outcome;
    expect(outcome).toMatchObject({ status: "refused", code: "unavailable" });
    expect(outcome?.status === "refused" && outcome.message.length).toBeGreaterThan(0);
  });

  it("un requestId déjà traité dans l'onglet n'est pas rejoué (rejeu du bridge)", async () => {
    const { link, api, useCase } = setup();
    useCase.start();
    link.receive(REQUEST);
    await flush();
    link.receive(REQUEST);
    await flush();
    expect(api.calls).toHaveLength(1);
    expect(link.replies).toHaveLength(1);
  });

  it("un requestId en cours d'appel n'est pas appelé deux fois", async () => {
    const { link, api, useCase } = setup();
    let release = () => {};
    api.gate = new Promise((resolve) => {
      release = resolve;
    });
    useCase.start();
    link.receive(REQUEST);
    link.receive(REQUEST);
    release();
    await flush();
    expect(api.calls).toHaveLength(1);
    expect(link.replies).toHaveLength(1);
  });

  it("si la réponse n'a pas pu partir (lien perdu), le rejeu du bridge est de nouveau traité", async () => {
    const { link, api, useCase } = setup();
    useCase.start();
    link.open = false;
    link.receive(REQUEST);
    await flush();
    expect(link.replies).toHaveLength(0);
    link.open = true;
    link.receive(REQUEST);
    await flush();
    expect(api.calls).toHaveLength(2);
    expect(link.replies).toHaveLength(1);
  });

  it("s'arrête à l'arrêt : plus d'écoute", () => {
    const { link, useCase } = setup();
    const stop = useCase.start();
    expect(link.subscribed).toBe(true);
    stop();
    expect(link.subscribed).toBe(false);
  });

  it("oublie les plus anciens requestId au-delà de la borne, sans jamais en rejouer un récent", async () => {
    const { link, api, useCase } = setup();
    useCase.start();
    for (let i = 0; i < 150; i += 1) link.receive({ ...REQUEST, requestId: `r${i}` });
    await flush();
    link.receive({ ...REQUEST, requestId: "r149" });
    await flush();
    expect(api.calls).toHaveLength(150);
  });

  describe("workflows (#213)", () => {
    const CREATE_WORKFLOW: AgentActionRequest = {
      ...REQUEST,
      requestId: "wf-1",
      action: {
        kind: "create_workflow",
        name: "Relecture",
        description: "",
        steps: [],
        startStepId: "a",
        maxLoops: 3,
      },
    };
    const START_WORKFLOW: AgentActionRequest = {
      ...REQUEST,
      requestId: "wf-2",
      action: { kind: "start_workflow", workflowId: "w1", taskId: "t2" },
    };
    const TASK_WITH_WORKFLOW: AgentActionRequest = {
      ...REQUEST,
      requestId: "wf-3",
      action: { kind: "create_task", title: "Relire", workflowId: "w1" },
    };
    const doneOf = (result: AgentActionOutcome & { status: "done" }): AgentActionOutcome => result;

    it("un workflow créé : relit la liste des workflows, sans toucher aux tâches", async () => {
      const { link, api, useCase, created, workflows } = setup();
      api.next = ok(
        doneOf({ status: "done", result: { kind: "create_workflow", workflowId: "w9" } }),
      );
      useCase.start();
      link.receive(CREATE_WORKFLOW);
      await flush();
      expect(api.calls).toEqual([CREATE_WORKFLOW]);
      expect(link.replies).toHaveLength(1);
      expect(workflows()).toBe(1);
      expect(created()).toBe(0);
    });

    it("un workflow lancé : relit tâches et exécutions, pas les workflows", async () => {
      const { link, api, useCase, created, workflows } = setup();
      api.next = ok(
        doneOf({
          status: "done",
          result: {
            kind: "start_workflow",
            runId: "r1",
            workflowId: "w1",
            taskId: "t2",
            agentId: "a",
          },
        }),
      );
      useCase.start();
      link.receive(START_WORKFLOW);
      await flush();
      expect(created()).toBe(1);
      expect(workflows()).toBe(0);
    });

    it("une tâche créée puis lancée (workflowId) : relit tâches et exécutions", async () => {
      const { link, api, useCase, created, workflows } = setup();
      api.next = ok(
        doneOf({
          status: "done",
          result: {
            kind: "create_task",
            taskId: "t3",
            taskStatus: "in_progress",
            officeId: "o",
            workflowRun: { runId: "r1", workflowId: "w1", agentId: "a" },
          },
        }),
      );
      useCase.start();
      link.receive(TASK_WITH_WORKFLOW);
      await flush();
      expect(created()).toBe(1);
      expect(workflows()).toBe(0);
    });

    it("un refus (brouillon invalide, budget) ne relit rien et part tel quel au bridge", async () => {
      const { link, api, useCase, created, workflows } = setup();
      const refusal: AgentActionOutcome = {
        status: "refused",
        code: "invalid_action",
        message: "« étapes » : boucle sans contrôle",
      };
      api.next = ok(refusal);
      useCase.start();
      link.receive(CREATE_WORKFLOW);
      await flush();
      expect(link.replies[0]?.outcome).toEqual(refusal);
      expect(created() + workflows()).toBe(0);
    });

    it("un rejeu du même requestId ne relit pas deux fois", async () => {
      const { link, api, useCase, workflows } = setup();
      api.next = ok(
        doneOf({ status: "done", result: { kind: "create_workflow", workflowId: "w9" } }),
      );
      useCase.start();
      link.receive(CREATE_WORKFLOW);
      await flush();
      link.receive(CREATE_WORKFLOW);
      await flush();
      expect(workflows()).toBe(1);
    });
  });
});
