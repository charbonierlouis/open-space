import {
  MAX_LISTED_PROJECTS,
  MAX_PERMISSION_MESSAGE_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { AssignTaskCommand } from "../../application/assign-task";
import {
  MAX_LISTED_PROJECTS as DOMAIN_MAX_LISTED_PROJECTS,
  MAX_PROJECT_NAME_LENGTH as DOMAIN_MAX_PROJECT_NAME_LENGTH,
} from "../../domain/workspace/project-listing";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertModelDeps,
  inertConnectorDeps,
  inertUpdateDeps,
  inertClaudeLoginDeps,
  inertAgentActionDeps,
  inertTaskMessageDeps,
  inertDiscoveryDeps,
} from "./testing/browser-deps";
import type { ParsedCommand } from "./command-parser";

const ASSIGN: AssignTaskCommand = {
  taskId: "t1",
  attemptId: "at1",
  prompt: "go",
  spec: {
    agentId: "a1",
    systemPrompt: "",
    model: "",
    allowedTools: [],
    toolApproval: "ask_always",
    workingDirectory: "projet",
  },
};

function setup(
  respondResult = true,
  listing: { names: string[]; truncated: boolean } = { names: [], truncated: false },
) {
  const calls: unknown[][] = [];
  const replies: BridgeEvent[] = [];
  const logged: string[] = [];
  const dispatcher = new CommandDispatcher({
    logger: { info: (line) => logged.push(line) },
    ...inertDiscoveryDeps,
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertConnectorDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    ...inertAgentChatDeps,
    ...inertModelDeps,
    assignTask: { execute: (command) => calls.push(["assign", command]) },
    interruptAgent: { execute: (agentId) => calls.push(["interrupt", agentId]) },
    respondToPermission: {
      execute: (requestId, allow, message, alwaysAllow) => {
        calls.push(
          alwaysAllow
            ? ["respond", requestId, allow, message, "toujours"]
            : ["respond", requestId, allow, message],
        );
        return respondResult;
      },
    },
    listProjects: {
      execute: () => {
        calls.push(["listProjects"]);
        return listing;
      },
    },
    decideCeo: {
      execute: (request) => {
        calls.push(["decideCeo", request]);
        return Promise.resolve();
      },
      reject: (requestId, taskId, message) => calls.push(["rejectCeo", requestId, taskId, message]),
    },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
  });
  const dispatch = (command: ParsedCommand) =>
    dispatcher.dispatch({ ok: true, command }, (event) => replies.push(event));
  return { calls, replies, logged, dispatcher, dispatch };
}

describe("CommandDispatcher : commande invalide (#463)", () => {
  function refuse(refusal: { error: string; taskId?: string; requestId?: string }) {
    const { dispatcher, replies, logged } = setup();
    dispatcher.dispatch({ ok: false, ...refusal }, (event) => replies.push(event));
    return { logged, replies };
  }

  it("journalise une seule ligne, avec le motif et la tâche, et répond à l'émetteur", () => {
    const { logged, replies } = refuse({ error: "task.assign : prompt requis", taskId: "t1" });
    expect(logged).toEqual(["[ws] commande refusée (tâche t1) : task.assign : prompt requis"]);
    expect(replies).toEqual([
      { type: "error", message: "commande invalide : task.assign : prompt requis", taskId: "t1" },
    ]);
  });

  it("sans tâche lisible : le motif seul", () => {
    expect(refuse({ error: "type inconnu" }).logged).toEqual([
      "[ws] commande refusée : type inconnu",
    ]);
  });

  it("un taskId hostile ne forge pas une autre ligne et reste court", () => {
    const { logged } = refuse({ error: "x", taskId: `t1\n[ws] faux\r${"a".repeat(10_000)}` });
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toMatch(/[\r\n]/);
    expect(logged[0]!.length).toBeLessThan(300);
  });

  it("une commande valide n'écrit aucun refus", () => {
    const { logged, dispatch } = setup();
    dispatch({ kind: "assign", command: ASSIGN });
    expect(logged).toEqual([]);
  });
});

describe("CommandDispatcher", () => {
  it("aiguille task.assign vers AssignTask", () => {
    const { calls, replies, dispatch } = setup();
    dispatch({ kind: "assign", command: ASSIGN });
    expect(calls).toEqual([["assign", { ...ASSIGN, canAskUser: true }]]);
    expect(replies).toEqual([]);
  });

  it("n'offre la question à l'utilisateur qu'à une connexion v32 ou plus (#326)", () => {
    const { calls, dispatcher } = setup();
    dispatcher.dispatch({ ok: true, command: { kind: "assign", command: ASSIGN } }, () => {}, {
      origin: "o",
      connectionId: "c",
      protocolVersion: 31,
    });
    expect(calls).toEqual([["assign", { ...ASSIGN, canAskUser: false }]]);
  });

  it("aiguille agent.interrupt vers InterruptAgent", () => {
    const { calls, dispatch } = setup();
    dispatch({ kind: "interrupt", agentId: "a1" });
    expect(calls).toEqual([["interrupt", "a1"]]);
  });

  it("aiguille permission.response vers RespondToPermission sans répondre à l'émetteur", () => {
    const { calls, replies, dispatch } = setup();
    dispatch({ kind: "respond", requestId: "r1", allow: false, message: "pas en prod" });
    expect(calls).toEqual([["respond", "r1", false, "pas en prod"]]);
    expect(replies).toEqual([]);
  });

  it("coupe une raison de refus trop longue à MAX_PERMISSION_MESSAGE_LENGTH", () => {
    const { calls, dispatch } = setup();
    dispatch({
      kind: "respond",
      requestId: "r1",
      allow: false,
      message: "x".repeat(MAX_PERMISSION_MESSAGE_LENGTH + 10),
    });
    expect(calls).toEqual([["respond", "r1", false, "x".repeat(MAX_PERMISSION_MESSAGE_LENGTH)]]);
  });

  it("transmet une réponse sans message avec un message absent", () => {
    const { calls, dispatch } = setup();
    dispatch({ kind: "respond", requestId: "r1", allow: true });
    expect(calls).toEqual([["respond", "r1", true, undefined]]);
  });

  it("transmet « toujours autoriser » au cas d'usage (#207)", () => {
    const { calls, dispatch } = setup();
    dispatch({ kind: "respond", requestId: "r1", allow: true, alwaysAllow: true });
    expect(calls).toEqual([["respond", "r1", true, undefined, "toujours"]]);
  });

  it("demande inconnue ou déjà résolue : erreur à l'émetteur avec le requestId", () => {
    const { replies, dispatch } = setup(false);
    dispatch({ kind: "respond", requestId: "r9", allow: true });
    expect(replies).toEqual([
      { type: "error", message: "demande de permission inconnue ou déjà résolue", requestId: "r9" },
    ]);
  });

  it("app.hello après l'authentification : erreur « déjà authentifié »", () => {
    const { calls, replies, dispatch } = setup();
    dispatch({ kind: "hello", protocolVersion: 3, token: "t" });
    expect(calls).toEqual([]);
    expect(replies).toEqual([{ type: "error", message: "déjà authentifié" }]);
  });

  it("projects.list : répond projects.listed à l'émetteur seul, sans rien exécuter d'autre", () => {
    const { calls, replies, dispatch } = setup(true, { names: ["alpha", "beta"], truncated: true });
    dispatch({ kind: "listProjects" });
    expect(calls).toEqual([["listProjects"]]);
    expect(replies).toEqual([
      { type: "projects.listed", projects: [{ name: "alpha" }, { name: "beta" }], truncated: true },
    ]);
  });

  it("les bornes du domaine (liste, longueur d'un nom) égalent celles du protocole", () => {
    expect(MAX_LISTED_PROJECTS).toBe(DOMAIN_MAX_LISTED_PROJECTS);
    expect(MAX_PROJECT_NAME_LENGTH).toBe(DOMAIN_MAX_PROJECT_NAME_LENGTH);
  });

  it("app.pair après l'authentification : erreur « déjà authentifié »", () => {
    const { calls, replies, dispatch } = setup();
    dispatch({ kind: "pair", protocolVersion: 5, code: "K7M4QX" });
    expect(calls).toEqual([]);
    expect(replies).toEqual([{ type: "error", message: "déjà authentifié" }]);
  });

  it("commande invalide : erreur à l'émetteur, rien n'est exécuté", () => {
    const { calls, replies, dispatcher } = setup();
    dispatcher.dispatch({ ok: false, error: "JSON invalide" }, (event) => replies.push(event));
    expect(calls).toEqual([]);
    expect(replies).toEqual([{ type: "error", message: "commande invalide : JSON invalide" }]);
  });

  it("une commande invalide qui nomme sa tâche : error avec taskId, sans rien exécuter", () => {
    const { calls, replies, dispatcher } = setup();
    dispatcher.dispatch(
      { ok: false, error: "task.assign : attemptId invalide", taskId: "t9" },
      (event) => replies.push(event),
    );
    expect(replies).toEqual([
      {
        type: "error",
        message: "commande invalide : task.assign : attemptId invalide",
        taskId: "t9",
      },
    ]);
    expect(calls).toEqual([]);
  });

  it("aiguille ceo.decide vers DecideCeo sans répondre à l'émetteur", () => {
    const { calls, replies, dispatch } = setup();
    const request = {
      requestId: "r1",
      task: { id: "t1", title: "T", description: "" },
      team: [],
      model: "",
    };
    dispatch({ kind: "decideCeo", request });
    expect(calls).toEqual([["decideCeo", request]]);
    expect(replies).toEqual([]);
  });

  it("refuse une demande de décision mal formée via DecideCeo.reject", () => {
    const { calls, replies, dispatch } = setup();
    dispatch({
      kind: "decideCeoInvalid",
      requestId: "r1",
      taskId: "t1",
      message: "équipe trop grande",
    });
    expect(calls).toEqual([["rejectCeo", "r1", "t1", "équipe trop grande"]]);
    expect(replies).toEqual([]);
  });
});
