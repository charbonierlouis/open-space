import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { ToolLinkReport } from "../../domain/tools/link-status";
import type { ToolRef } from "../../domain/tools/tool-ref";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertLoggerDeps,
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

const TOOL: ToolRef = { kind: "plugin", id: "p", name: "P", path: "a" };

function setup() {
  const linked: Array<[ToolRef, string]> = [];
  const linkOptions: unknown[] = [];
  const checked: ToolRef[][] = [];
  const reports: ToolLinkReport[] = [{ toolId: "p", status: "unlinked" }];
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
    linkTool: {
      execute: (tool, origin, options) => {
        linked.push([tool, origin]);
        linkOptions.push(options);
      },
    },
    checkTools: {
      execute: (tools) => {
        checked.push([...tools]);
        return reports;
      },
    },
  });
  return { dispatcher, linked, linkOptions, checked, replies };
}

describe("CommandDispatcher — outils (#117)", () => {
  it("tool.link : demande transmise avec l'origine de la connexion, aucune réponse directe", () => {
    const { dispatcher, linked, replies } = setup();
    dispatcher.dispatch(
      { ok: true, command: { kind: "linkTool", tool: TOOL } },
      (e) => replies.push(e),
      { origin: "https://app.example", connectionId: "c1" },
    );
    expect(linked).toEqual([[TOOL, "https://app.example"]]);
    expect(replies).toEqual([]);
  });

  it("tool.link : la version négociée est transmise", () => {
    const { dispatcher, linkOptions } = setup();
    dispatcher.dispatch({ ok: true, command: { kind: "linkTool", tool: TOOL } }, () => {}, {
      origin: "https://app.example",
      connectionId: "c1",
      protocolVersion: 27,
    });
    expect(linkOptions).toEqual([{ protocolVersion: 27 }]);
  });

  it("tools.check : réponse tools.checked à l'émetteur seul (reply)", () => {
    const { dispatcher, checked, replies } = setup();
    dispatcher.dispatch(
      { ok: true, command: { kind: "checkTools", tools: [TOOL] } },
      (e) => replies.push(e),
      { origin: "https://app.example", connectionId: "c1" },
    );
    expect(checked).toEqual([[TOOL]]);
    expect(replies).toEqual([
      { type: "tools.checked", tools: [{ toolId: "p", status: "unlinked" }] },
    ]);
  });
});
