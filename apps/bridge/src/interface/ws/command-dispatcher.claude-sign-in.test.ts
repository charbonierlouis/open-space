import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { ClaudeSignInCheck } from "../../application/check-claude-sign-in";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertLoggerDeps,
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

function setup(answer: () => Promise<ClaudeSignInCheck>) {
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertDiscoveryDeps,
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertConnectorDeps,
    ...inertLoggerDeps,
    ...inertBrowserDeps,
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
    checkClaudeSignIn: { execute: answer },
  });
  const ask = async () => {
    dispatcher.dispatch({ ok: true, command: { kind: "checkClaudeSignIn" } }, (e) =>
      replies.push(e),
    );
    await new Promise((resolve) => setImmediate(resolve));
    return replies;
  };
  return { ask };
}

describe("CommandDispatcher — claude.check (#163)", () => {
  it("abonnement, clé API ou fournisseur externe : signed_in, sans dire la méthode", async () => {
    for (const method of ["subscription", "api_key", "external"] as const) {
      expect(await setup(() => Promise.resolve(method)).ask()).toEqual([
        { type: "claude.checked", signIn: "signed_in" },
      ]);
    }
  });

  it("aucun identifiant : signed_out", async () => {
    expect(await setup(() => Promise.resolve("signed_out")).ask()).toEqual([
      { type: "claude.checked", signIn: "signed_out" },
    ]);
  });

  it("échec ou rejet : unknown, jamais d'error", async () => {
    expect(await setup(() => Promise.resolve("unknown")).ask()).toEqual([
      { type: "claude.checked", signIn: "unknown" },
    ]);
    expect(await setup(() => Promise.reject(new Error("boum"))).ask()).toEqual([
      { type: "claude.checked", signIn: "unknown" },
    ]);
  });
});
