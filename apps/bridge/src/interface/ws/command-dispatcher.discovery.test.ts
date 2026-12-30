import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { DiscoveryOutcome } from "../../domain/tools/discovery/discovery-outcome";
import { CommandDispatcher } from "./command-dispatcher";
import type { ParseResult } from "./command-parser";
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
} from "./testing/browser-deps";

const OUTCOME: DiscoveryOutcome = {
  sources: [{ source: "claude_code_plugins", state: "absent" }],
  entries: [],
  truncated: false,
};

function setup(discover: () => Promise<DiscoveryOutcome> = () => Promise.resolve(OUTCOME)) {
  const discovered: string[] = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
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
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    discoverTools: {
      execute: (connectionId) => {
        discovered.push(connectionId);
        return discover();
      },
    },
  });
  const send = async (
    command: Parameters<CommandDispatcher["dispatch"]>[0],
    protocolVersion?: number,
  ) => {
    dispatcher.dispatch(command, (event) => replies.push(event), {
      origin: "http://localhost:3000",
      connectionId: "c1",
      ...(protocolVersion === undefined ? {} : { protocolVersion }),
    });
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { send, discovered, replies };
}

const DISCOVER: ParseResult = { ok: true, command: { kind: "discoverTools" } };

describe("CommandDispatcher : tools.discover (#148, #290)", () => {
  it("réponse tools.discovered à l'émetteur seul, pour sa connexion", async () => {
    const { send, discovered, replies } = setup();
    await send(DISCOVER, 27);
    expect(discovered).toEqual(["c1"]);
    expect(replies).toEqual([
      {
        type: "tools.discovered",
        sources: [{ source: "claude_code_plugins", state: "absent" }],
        entries: [],
        truncated: false,
      },
    ]);
  });

  it("version négociée absente : la dernière version, donc acceptée", async () => {
    const { send, replies } = setup();
    await send(DISCOVER);
    expect(replies).toHaveLength(1);
  });

  it("version négociée antérieure à TOOL_DISCOVERY_PROTOCOL_VERSION : error comme pour une commande inconnue, rien n'est lu", async () => {
    const { send, discovered, replies } = setup();
    await send(DISCOVER, 15);
    expect(discovered).toEqual([]);
    expect(replies).toEqual([{ type: "error", message: "type de commande inconnu" }]);
  });

  it("n'échoue jamais : une panne inattendue donne la source illisible", async () => {
    const { send, replies } = setup(() => Promise.reject(new Error("FAUXSECRET dans le message")));
    await send(DISCOVER, 27);
    expect(replies).toEqual([
      {
        type: "tools.discovered",
        sources: [{ source: "claude_code_plugins", state: "unreadable" }],
        entries: [],
        truncated: false,
      },
    ]);
    expect(JSON.stringify(replies)).not.toContain("FAUX");
  });
});
