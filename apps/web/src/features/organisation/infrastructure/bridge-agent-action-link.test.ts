import { AGENT_ACTION_REQUEST_ID_PATTERN } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { AgentActionRequest } from "../application/agent-action-link";
import { BridgeAgentActionLink, toAgentActionRequest } from "./bridge-agent-action-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of [...this.listeners])
      l({ type: "message", message, ...(replayed && { replayed }) });
  }
}

const EVENT: ChannelMessage = {
  type: "agent.action",
  requestId: "req_1-A",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { kind: "create_task", title: "Relire", description: "Le texte", agentId: "agent-2" },
};

describe("toAgentActionRequest : lecture défensive de l'événement agent.action", () => {
  it("lit une demande valide sans le type", () => {
    expect(toAgentActionRequest(EVENT)).toEqual({
      requestId: "req_1-A",
      taskId: "source",
      attemptId: "attempt-1",
      agentId: "agent-1",
      action: { kind: "create_task", title: "Relire", description: "Le texte", agentId: "agent-2" },
    });
  });

  it("recopie champ par champ : un champ en trop n'est jamais conservé", () => {
    const read = toAgentActionRequest({
      ...EVENT,
      extra: 1,
      action: { kind: "create_task", title: "T", officeId: "o", evil: true },
    });
    expect(read).toEqual({
      requestId: "req_1-A",
      taskId: "source",
      attemptId: "attempt-1",
      agentId: "agent-1",
      action: { kind: "create_task", title: "T", officeId: "o" },
    });
  });

  it.each([
    ["autre type", { ...EVENT, type: "agent.status" }],
    ["requestId hors motif", { ...EVENT, requestId: "a b" }],
    ["requestId trop long", { ...EVENT, requestId: "a".repeat(65) }],
    ["requestId absent", { ...EVENT, requestId: undefined }],
    ["taskId vide", { ...EVENT, taskId: "" }],
    ["attemptId absent", { ...EVENT, attemptId: undefined }],
    ["agentId numérique", { ...EVENT, agentId: 3 }],
    ["action absente", { ...EVENT, action: undefined }],
    ["sorte inconnue", { ...EVENT, action: { kind: "run_workflow", title: "T" } }],
    ["titre absent", { ...EVENT, action: { kind: "create_task" } }],
    ["titre non textuel", { ...EVENT, action: { kind: "create_task", title: 4 } }],
    [
      "description non textuelle",
      { ...EVENT, action: { kind: "create_task", title: "T", description: 1 } },
    ],
    ["agent cible vide", { ...EVENT, action: { kind: "create_task", title: "T", agentId: "" } }],
    [
      "bureau cible non textuel",
      { ...EVENT, action: { kind: "create_task", title: "T", officeId: 2 } },
    ],
    ["action tableau", { ...EVENT, action: [] }],
  ])("ignore une forme invalide : %s", (_name, message) => {
    expect(toAgentActionRequest(message as ChannelMessage)).toBeNull();
  });

  it("le motif du requestId est celui du protocole", () => {
    expect(AGENT_ACTION_REQUEST_ID_PATTERN.test("req_1-A")).toBe(true);
  });
});

const CREATE_WORKFLOW = {
  kind: "create_workflow",
  name: "Rédiger puis relire",
  description: "Un texte, une relecture.",
  startStepId: "write",
  maxLoops: 3,
  steps: [
    {
      id: "write",
      type: "work",
      title: "Rédiger",
      instructions: "Rédige.",
      agentId: "agent-2",
      next: { kind: "step", stepId: "review" },
    },
    {
      id: "review",
      type: "check",
      title: "Relire",
      instructions: "Relis.",
      agentId: "agent-1",
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "write" },
    },
  ],
};

describe("toAgentActionRequest : actions de workflow (#213, v24)", () => {
  const read = (action: unknown) =>
    toAgentActionRequest({ ...EVENT, action } as unknown as ChannelMessage)?.action;

  it("lit une création de workflow, étape par étape", () => {
    expect(read(CREATE_WORKFLOW)).toEqual(CREATE_WORKFLOW);
  });

  it("recopie champ par champ : un champ en trop n'est jamais conservé", () => {
    const withExtra = {
      ...CREATE_WORKFLOW,
      evil: true,
      steps: CREATE_WORKFLOW.steps.map((step) => ({ ...step, evil: 1 })),
    };
    expect(read(withExtra)).toEqual(CREATE_WORKFLOW);
  });

  it("lit un lancement de workflow", () => {
    expect(read({ kind: "start_workflow", workflowId: "wf-1", taskId: "t-2", evil: 1 })).toEqual({
      kind: "start_workflow",
      workflowId: "wf-1",
      taskId: "t-2",
    });
  });

  it("lit le workflowId d'une création de tâche", () => {
    expect(read({ kind: "create_task", title: "T", workflowId: "wf-1" })).toEqual({
      kind: "create_task",
      title: "T",
      workflowId: "wf-1",
    });
  });

  it.each([
    ["nom non textuel", { ...CREATE_WORKFLOW, name: 3 }],
    ["description non textuelle", { ...CREATE_WORKFLOW, description: null }],
    ["étape de départ absente", { ...CREATE_WORKFLOW, startStepId: undefined }],
    ["maxLoops non numérique", { ...CREATE_WORKFLOW, maxLoops: "3" }],
    ["étapes non tableau", { ...CREATE_WORKFLOW, steps: {} }],
    ["étape non objet", { ...CREATE_WORKFLOW, steps: ["x"] }],
    [
      "type d'étape inconnu",
      { ...CREATE_WORKFLOW, steps: [{ ...CREATE_WORKFLOW.steps[0], type: "loop" }] },
    ],
    [
      "agent d'étape vide",
      { ...CREATE_WORKFLOW, steps: [{ ...CREATE_WORKFLOW.steps[0], agentId: "" }] },
    ],
    [
      "suite mal formée",
      { ...CREATE_WORKFLOW, steps: [{ ...CREATE_WORKFLOW.steps[0], next: { kind: "loop" } }] },
    ],
    [
      "suite d'un contrôle absente",
      { ...CREATE_WORKFLOW, steps: [{ ...CREATE_WORKFLOW.steps[1], onKo: undefined }] },
    ],
    ["lancement sans tâche", { kind: "start_workflow", workflowId: "wf-1" }],
    ["lancement sans workflow", { kind: "start_workflow", taskId: "t" }],
    ["workflowId de tâche vide", { kind: "create_task", title: "T", workflowId: "" }],
  ])("ignore une forme invalide : %s", (_name, action) => {
    expect(read(action)).toBeUndefined();
  });
});

describe("BridgeAgentActionLink", () => {
  it("transmet les demandes lues, y compris rejouées, et ignore le reste", () => {
    const channel = new FakeChannel();
    const link = new BridgeAgentActionLink(channel);
    const seen: AgentActionRequest[] = [];
    link.subscribe((request) => seen.push(request));
    channel.receive(EVENT);
    channel.receive(EVENT, true);
    channel.receive({ type: "agent.status", agentId: "a" });
    channel.receive({ ...EVENT, requestId: "!" });
    expect(seen.map((r) => r.requestId)).toEqual(["req_1-A", "req_1-A"]);
  });

  it("répond par agent.action_result avec l'issue telle quelle", () => {
    const channel = new FakeChannel();
    const link = new BridgeAgentActionLink(channel);
    const outcome = {
      status: "refused",
      code: "unavailable",
      message: "Injoignable.",
    } as const;
    expect(link.reply("req_1-A", outcome)).toBe(true);
    expect(channel.posted).toEqual([
      { type: "agent.action_result", requestId: "req_1-A", outcome },
    ]);
  });

  it("rend false quand le canal n'est pas relié", () => {
    const channel = new FakeChannel();
    channel.open = false;
    const link = new BridgeAgentActionLink(channel);
    expect(link.reply("r", { status: "refused", code: "unavailable", message: "m" })).toBe(false);
  });

  it("n'écoute plus une fois le dernier abonné parti", () => {
    const channel = new FakeChannel();
    const link = new BridgeAgentActionLink(channel);
    const stop = link.subscribe(() => {});
    expect(channel.listeners.size).toBe(1);
    stop();
    expect(channel.listeners.size).toBe(0);
  });
});
