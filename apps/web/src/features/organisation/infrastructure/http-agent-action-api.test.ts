import type { AgentActionOutcome } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { AgentActionRequest } from "../application/agent-action-link";
import type { FetchLike } from "./http-company-api";
import { HttpAgentActionApi } from "./http-agent-action-api";

const REQUEST: AgentActionRequest = {
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { kind: "create_task", title: "Relire" },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(respond: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond();
  };
  return { api: new HttpAgentActionApi(fetchFn), calls };
}

const DONE: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_task", taskId: "t2", taskStatus: "backlog", officeId: "o" },
};

describe("HttpAgentActionApi.perform : POST /api/tasks/from-agent", () => {
  it("envoie la demande sans type et rend l'issue du serveur", async () => {
    const { api, calls } = setup(() => json(200, DONE));
    const result = await api.perform(REQUEST);
    expect(result).toEqual({ ok: true, value: DONE });
    expect(calls[0]?.url).toBe("/api/tasks/from-agent");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(REQUEST);
  });

  it("lit la tâche lancée dans un workflow (create_task + workflowId)", async () => {
    const launched: AgentActionOutcome = {
      status: "done",
      result: {
        kind: "create_task",
        taskId: "t2",
        taskStatus: "in_progress",
        officeId: "o2",
        workflowRun: { runId: "run-1", workflowId: "wf-1", agentId: "agent-2" },
      },
    };
    const { api } = setup(() => json(200, launched));
    expect(await api.perform(REQUEST)).toEqual({ ok: true, value: launched });
  });

  it("lit un workflow créé et un workflow lancé", async () => {
    const created: AgentActionOutcome = {
      status: "done",
      result: { kind: "create_workflow", workflowId: "wf-1" },
    };
    const started: AgentActionOutcome = {
      status: "done",
      result: {
        kind: "start_workflow",
        taskId: "t2",
        workflowId: "wf-1",
        runId: "run-1",
        agentId: "agent-2",
      },
    };
    expect(await setup(() => json(200, created)).api.perform(REQUEST)).toEqual({
      ok: true,
      value: created,
    });
    expect(await setup(() => json(200, started)).api.perform(REQUEST)).toEqual({
      ok: true,
      value: started,
    });
  });

  it("recopie champ par champ : un champ en trop du serveur n'est pas conservé", async () => {
    const body = {
      status: "done",
      result: { kind: "create_workflow", workflowId: "wf-1", evil: true },
      evil: 1,
    };
    expect(await setup(() => json(200, body)).api.perform(REQUEST)).toEqual({
      ok: true,
      value: { status: "done", result: { kind: "create_workflow", workflowId: "wf-1" } },
    });
  });

  it("rend un refus de workflow tel quel (nouveaux codes)", async () => {
    for (const code of ["unknown_workflow", "workflow_not_launchable", "task_not_launchable"]) {
      const refused = { status: "refused", code, message: "Non." };
      expect(await setup(() => json(200, refused)).api.perform(REQUEST)).toEqual({
        ok: true,
        value: refused,
      });
    }
  });

  it.each([
    [
      "tâche « En cours » sans exécution",
      {
        status: "done",
        result: { kind: "create_task", taskId: "t", taskStatus: "in_progress", officeId: "o" },
      },
    ],
    [
      "exécution sur une tâche non « En cours »",
      {
        status: "done",
        result: {
          kind: "create_task",
          taskId: "t",
          taskStatus: "todo",
          officeId: "o",
          workflowRun: { runId: "r", workflowId: "w", agentId: "a" },
        },
      },
    ],
    ["workflow créé sans identifiant", { status: "done", result: { kind: "create_workflow" } }],
    [
      "lancement sans exécution",
      { status: "done", result: { kind: "start_workflow", taskId: "t", workflowId: "w" } },
    ],
  ])("une réponse 200 incohérente est un échec indisponible : %s", async (_n, body) => {
    expect(await setup(() => json(200, body)).api.perform(REQUEST)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });

  it("rend un refus métier du serveur tel quel", async () => {
    const refused = { status: "refused", code: "depth_exceeded", message: "Trop profond." };
    const { api } = setup(() => json(200, refused));
    expect(await api.perform(REQUEST)).toEqual({ ok: true, value: refused });
  });

  it.each([
    ["issue sans statut", { foo: 1 }],
    ["code de refus inconnu", { status: "refused", code: "weird", message: "m" }],
    [
      "statut de tâche inconnu",
      {
        status: "done",
        result: { kind: "create_task", taskId: "t", taskStatus: "done", officeId: "o" },
      },
    ],
    [
      "résultat d'une autre sorte",
      { status: "done", result: { kind: "x", taskId: "t", taskStatus: "todo", officeId: "o" } },
    ],
    ["message non textuel", { status: "refused", code: "unavailable", message: 3 }],
    ["corps null", null],
  ])("une réponse 200 illisible est un échec indisponible : %s", async (_n, body) => {
    const { api } = setup(() => json(200, body));
    expect(await api.perform(REQUEST)).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("401 : session expirée", async () => {
    const { api } = setup(() => json(401, {}));
    expect(await api.perform(REQUEST)).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });

  it.each([400, 429, 500])("%i et le réseau : échec", async (status) => {
    const { api } = setup(() => json(status, { error: { code: "x", message: "m" } }));
    const result = await api.perform(REQUEST);
    expect(result.ok).toBe(false);
  });

  it("réseau coupé : indisponible", async () => {
    const { api } = setup(() => {
      throw new Error("réseau");
    });
    expect(await api.perform(REQUEST)).toEqual({ ok: false, error: { kind: "unavailable" } });
  });
});
