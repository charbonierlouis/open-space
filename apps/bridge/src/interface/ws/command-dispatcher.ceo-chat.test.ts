import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { CeoChatEvent } from "../../domain/ceo/chat/events";
import { chatRequest } from "../../testing/ceo-chat-fixtures";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertLoggerDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertDiscoveryDeps,
  inertModelDeps,
  inertConnectorDeps,
  inertUpdateDeps,
  inertClaudeLoginDeps,
  inertAgentActionDeps,
  inertTaskMessageDeps,
} from "./testing/browser-deps";

type Call = [string, ...unknown[]];

function setup(chatEvents: CeoChatEvent[] = []) {
  const calls: Call[] = [];
  const versions: Array<number | undefined> = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertDiscoveryDeps,
    ...inertLoggerDeps,
    ...inertBrowserDeps,
    ...inertDeliverableDeps,
    ...inertAgentChatDeps,
    ...inertModelDeps,
    ...inertClaudeSignInDeps,
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertConnectorDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: {
      execute: (connectionId, request, emit) => {
        calls.push(["execute", connectionId, request.requestId]);
        versions.push(request.protocolVersion);
        for (const event of chatEvents) emit(event);
        return Promise.resolve();
      },
      reject: (requestId, message, emit) => {
        calls.push(["reject", requestId, message]);
        emit({ kind: "CeoChatFailed", requestId, reason: "invalid_request", message });
      },
      cancel: (connectionId, requestId) => {
        calls.push(["cancel", connectionId, requestId]);
      },
    },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
  });
  const send = (parsed: Parameters<CommandDispatcher["dispatch"]>[0], protocolVersion?: number) =>
    dispatcher.dispatch(parsed, (event) => replies.push(event), {
      origin: "http://localhost:3000",
      connectionId: "c1",
      ...(protocolVersion === undefined ? {} : { protocolVersion }),
    });
  return { send, calls, replies, versions };
}

const message = { ok: true, command: { kind: "chatWithCeo", request: chatRequest() } } as const;

describe("CommandDispatcher — discussion avec le CEO (#126)", () => {
  it("ceo.message : démarre la discussion de la connexion et traduit les événements en BridgeEvent à l'émetteur", () => {
    const usage = {
      inputTokens: 1,
      outputTokens: 2,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0,
      durationMs: 1,
      numTurns: 1,
    };
    const proposal = { title: "T", officeId: "o1", agentId: "a1", reason: "R" };
    const { send, calls, replies } = setup([
      { kind: "CeoChatDelta", requestId: "m1", seq: 0, text: "Bonjour" },
      { kind: "CeoChatProposed", requestId: "m1", proposal },
      { kind: "CeoChatDone", requestId: "m1", text: "Bonjour", truncated: false, proposal, usage },
      { kind: "CeoChatDone", requestId: "m1", text: "x", truncated: true },
      { kind: "CeoChatFailed", requestId: "m1", reason: "timeout", message: "trop long" },
    ]);
    send(message, 17);
    expect(calls).toEqual([["execute", "c1", "m1"]]);
    expect(replies).toEqual([
      { type: "ceo.delta", requestId: "m1", seq: 0, text: "Bonjour" },
      { type: "ceo.proposal", requestId: "m1", proposal },
      { type: "ceo.done", requestId: "m1", text: "Bonjour", truncated: false, proposal, usage },
      { type: "ceo.done", requestId: "m1", text: "x", truncated: true },
      { type: "ceo.chat_failed", requestId: "m1", reason: "timeout", message: "trop long" },
    ]);
  });

  it("sans protocolVersion : la dernière version", () => {
    const { send, calls } = setup();
    send(message);
    expect(calls).toHaveLength(1);
  });

  it("transmet la version négociée au cas d'usage (l'outil de routine en dépend)", () => {
    const { send, versions } = setup();
    send(message, 29);
    send(message, 30);
    expect(versions).toEqual([29, 30]);
  });

  it("ceo.message hors bornes : ceo.chat_failed invalid_request", () => {
    const { send, calls, replies } = setup();
    send(
      {
        ok: true,
        command: { kind: "chatWithCeoInvalid", requestId: "m1", message: "message vide" },
      },
      17,
    );
    expect(calls).toEqual([["reject", "m1", "message vide"]]);
    expect(replies).toEqual([
      {
        type: "ceo.chat_failed",
        requestId: "m1",
        reason: "invalid_request",
        message: "message vide",
      },
    ]);
  });

  it("ceo.chat_cancel : annule la demande de la connexion", () => {
    const { send, calls, replies } = setup();
    send({ ok: true, command: { kind: "cancelCeoChat", requestId: "m1" } }, 17);
    expect(calls).toEqual([["cancel", "c1", "m1"]]);
    expect(replies).toEqual([]);
  });

  it("connexion négociée avant la v17 : error, aucune session", () => {
    const { send, calls, replies } = setup();
    send(message, 16);
    send({ ok: true, command: { kind: "chatWithCeoInvalid", requestId: "m2", message: "x" } }, 16);
    send({ ok: true, command: { kind: "cancelCeoChat", requestId: "m3" } }, 12);
    expect(calls).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", requestId: "m1" },
      { type: "error", message: "type de commande inconnu", requestId: "m2" },
      { type: "error", message: "type de commande inconnu", requestId: "m3" },
    ]);
  });
});
