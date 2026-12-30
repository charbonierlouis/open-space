import { CLAUDE_LOGIN_PROTOCOL_VERSION } from "@open-space/shared/domain";
import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { ClaudeLoginResult } from "../../application/start-claude-login";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertAgentActionDeps,
  inertTaskMessageDeps,
  inertBrowserDeps,
  inertLoggerDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertDiscoveryDeps,
  inertModelDeps,
  inertConnectorDeps,
  inertUpdateDeps,
} from "./testing/browser-deps";

function setup(answer: () => Promise<ClaudeLoginResult>) {
  const replies: BridgeEvent[] = [];
  let calls = 0;
  const dispatcher = new CommandDispatcher({
    ...inertDiscoveryDeps,
    ...inertUpdateDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertConnectorDeps,
    ...inertLoggerDeps,
    ...inertBrowserDeps,
    ...inertDeliverableDeps,
    ...inertAgentChatDeps,
    ...inertModelDeps,
    ...inertClaudeSignInDeps,
    startClaudeLogin: {
      execute: () => {
        calls += 1;
        return answer();
      },
    },
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
  });
  const ask = async (protocolVersion?: number) => {
    dispatcher.dispatch(
      { ok: true, command: { kind: "startClaudeLogin" } },
      (e) => replies.push(e),
      {
        origin: "http://localhost:3000",
        connectionId: "c1",
        ...(protocolVersion === undefined ? {} : { protocolVersion }),
      },
    );
    await new Promise((resolve) => setImmediate(resolve));
    return replies;
  };
  return { ask, calls: () => calls };
}

describe("CommandDispatcher : claude.login (#216)", () => {
  it("démarré : claude.login_started à l'émetteur seul", async () => {
    const { ask, calls } = setup(() => Promise.resolve({ type: "claude.login_started" }));
    expect(await ask()).toEqual([{ type: "claude.login_started" }]);
    expect(calls()).toBe(1);
  });

  it("échec : claude.login_failed avec la raison énumérée", async () => {
    const { ask } = setup(() =>
      Promise.resolve({ type: "claude.login_failed", reason: "binary_not_found" }),
    );
    expect(await ask(CLAUDE_LOGIN_PROTOCOL_VERSION)).toEqual([
      { type: "claude.login_failed", reason: "binary_not_found" },
    ]);
  });

  it("rejet inattendu du cas d'usage : no_terminal, jamais d'erreur brute", async () => {
    const { ask } = setup(() => Promise.reject(new Error("boum C:\\secret")));
    expect(await ask()).toEqual([{ type: "claude.login_failed", reason: "no_terminal" }]);
  });

  it("version négociée antérieure : error, rien n'est lancé", async () => {
    const { ask, calls } = setup(() => Promise.resolve({ type: "claude.login_started" }));
    const replies = await ask(CLAUDE_LOGIN_PROTOCOL_VERSION - 1);
    expect(replies).toEqual([{ type: "error", message: "type de commande inconnu" }]);
    expect(calls()).toBe(0);
  });
});
