import type { BridgeEvent } from "@open-space/shared/contracts";
import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { ConnectorsListing } from "../../domain/connectors/events";
import { CommandDispatcher, type CommandDispatcherDeps } from "./command-dispatcher";
import {
  inertAgentActionDeps,
  inertTaskMessageDeps,
  inertConnectorDeps,
  inertBrowserDeps,
  inertLoggerDeps,
  inertClaudeLoginDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertModelDeps,
  inertUpdateDeps,
} from "./testing/browser-deps";

const LISTING: ConnectorsListing = { state: "ok", connectors: [], truncated: false };

function setup(over: Partial<CommandDispatcherDeps> = {}) {
  const calls: unknown[] = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertLoggerDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    ...inertAgentChatDeps,
    ...inertModelDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    discoverTools: {
      execute: () => Promise.resolve({ sources: [], entries: [], truncated: false }),
    },
    listConnectors: {
      execute: (options) => {
        calls.push(["list", options]);
        return Promise.resolve(LISTING);
      },
    },
    addConnector: {
      execute: (request) => {
        calls.push(["add", request]);
        return Promise.resolve({
          type: "connector.added" as const,
          requestId: request.requestId,
          name: "github",
        });
      },
    },
    loginConnector: {
      execute: (name) => {
        calls.push(["login", name]);
        return Promise.resolve({ type: "connector.login_started" as const, name });
      },
    },
    removeConnector: {
      execute: (request) => {
        calls.push(["remove", request]);
        return Promise.resolve({
          type: "connector.removed" as const,
          requestId: request.requestId,
          name: request.name,
        });
      },
    },
    trustConnector: inertConnectorDeps.trustConnector,
    discoverClaudeDesktop: inertConnectorDeps.discoverClaudeDesktop,
    importDesktopConnector: inertConnectorDeps.importDesktopConnector,
    ...over,
  });
  const dispatch = (command: object, protocolVersion = PROTOCOL_VERSION) =>
    dispatcher.dispatch({ ok: true, command: command as never }, (event) => replies.push(event), {
      origin: "https://app.example",
      connectionId: "c1",
      protocolVersion,
    });
  return { dispatch, calls, replies };
}

describe("CommandDispatcher — connecteurs Claude Code (#290)", () => {
  it("listConnectors : réponse connectors.listed à l'émetteur, refresh transmis", async () => {
    const { dispatch, calls, replies } = setup();
    dispatch({ kind: "listConnectors", refresh: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([["list", { refresh: true }]]);
    expect(replies).toEqual([
      { type: "connectors.listed", state: "ok", connectors: [], truncated: false },
    ]);
  });

  it("listConnectors : une lecture qui rejette donne unavailable, jamais une erreur", async () => {
    const { dispatch, replies } = setup({
      listConnectors: { execute: () => Promise.reject(new Error("boom")) },
    });
    dispatch({ kind: "listConnectors", refresh: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([{ type: "connectors.listed", state: "unavailable" }]);
  });

  it("addConnector : brouillon, requestId et origine de la connexion transmis ; réponse à l'émetteur", async () => {
    const { dispatch, calls, replies } = setup();
    const draft = { name: "github", transport: "stdio", command: "npx x" };
    dispatch({ kind: "addConnector", requestId: "req-1", draft });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([["add", { requestId: "req-1", draft, origin: "https://app.example" }]]);
    expect(replies).toEqual([{ type: "connector.added", requestId: "req-1", name: "github" }]);
  });

  it("addConnector qui rejette : connector.add_failed failed", async () => {
    const { dispatch, replies } = setup({
      addConnector: { execute: () => Promise.reject(new Error("boom SECRET")) },
    });
    dispatch({ kind: "addConnector", requestId: "req-1", draft: {} });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([
      { type: "connector.add_failed", requestId: "req-1", reason: "failed" },
    ]);
  });

  it("loginConnector et removeConnector : réponses à l'émetteur", async () => {
    const { dispatch, calls, replies } = setup();
    dispatch({ kind: "loginConnector", name: "claude.ai Figma" });
    dispatch({ kind: "removeConnector", requestId: "req-2", name: "github" });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([
      ["login", "claude.ai Figma"],
      ["remove", { requestId: "req-2", name: "github", origin: "https://app.example" }],
    ]);
    expect(replies).toEqual([
      { type: "connector.login_started", name: "claude.ai Figma" },
      { type: "connector.removed", requestId: "req-2", name: "github" },
    ]);
  });

  it("loginConnector et removeConnector qui rejettent : échec énuméré, jamais le message", async () => {
    const { dispatch, replies } = setup({
      loginConnector: { execute: () => Promise.reject(new Error("boom")) },
      removeConnector: { execute: () => Promise.reject(new Error("boom")) },
    });
    dispatch({ kind: "loginConnector", name: "github" });
    dispatch({ kind: "removeConnector", requestId: "req-2", name: "github" });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([
      { type: "connector.login_failed", name: "github", reason: "failed" },
      { type: "connector.remove_failed", requestId: "req-2", reason: "failed" },
    ]);
  });

  it("version négociée trop ancienne : même réponse qu'à une commande inconnue", () => {
    const { dispatch, calls, replies } = setup();
    dispatch({ kind: "listConnectors", refresh: false }, 26);
    dispatch({ kind: "addConnector", requestId: "req-1", draft: {} }, 26);
    dispatch({ kind: "loginConnector", name: "x" }, 26);
    dispatch({ kind: "removeConnector", requestId: "req-2", name: "x" }, 26);
    expect(calls).toEqual([]);
    expect(replies).toHaveLength(4);
    for (const reply of replies) {
      expect(reply).toMatchObject({ type: "error", message: "type de commande inconnu" });
    }
  });
});

describe("CommandDispatcher — autorisation automatique (#297)", () => {
  it("trustConnector : nom, choix et origine transmis ; réponse à l'émetteur seul", async () => {
    const calls: unknown[] = [];
    const { dispatch, replies } = setup({
      trustConnector: {
        execute: (request) => {
          calls.push(request);
          return Promise.resolve({
            type: "connector.trusted" as const,
            name: request.name,
            trusted: request.trusted,
          });
        },
      },
    });
    dispatch({ kind: "trustConnector", name: "figma", trusted: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([{ name: "figma", trusted: true, origin: "https://app.example" }]);
    expect(replies).toEqual([{ type: "connector.trusted", name: "figma", trusted: true }]);
  });

  it("un site en v27 ne peut pas l'envoyer : error, le cas d'usage n'est jamais appelé", async () => {
    const calls: unknown[] = [];
    const { dispatch, replies } = setup({
      trustConnector: {
        execute: (request) => {
          calls.push(request);
          return Promise.resolve({ type: "connector.trusted" as const, name: "x", trusted: true });
        },
      },
    });
    dispatch({ kind: "trustConnector", name: "figma", trusted: true }, 27);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([]);
    expect(replies).toEqual([{ type: "error", message: "type de commande inconnu" }]);
  });

  it("trustConnector qui rejette : trust_failed failed, jamais le message", async () => {
    const { dispatch, replies } = setup({
      trustConnector: { execute: () => Promise.reject(new Error("boom SECRET")) },
    });
    dispatch({ kind: "trustConnector", name: "figma", trusted: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([{ type: "connector.trust_failed", name: "figma", reason: "failed" }]);
  });
});
