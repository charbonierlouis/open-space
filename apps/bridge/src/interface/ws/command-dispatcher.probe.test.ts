import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { ProbeResult } from "../../domain/tools/probe/probe-outcome";
import { CommandDispatcher } from "./command-dispatcher";
import type { ParseResult } from "./command-parser";
import {
  inertBrowserDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertDiscoveryDeps,
  inertModelDeps,
  inertUpdateDeps,
  inertClaudeLoginDeps,
  inertAgentActionDeps,
} from "./testing/browser-deps";

function setup(probe: (connectionId: string, url: string) => Promise<ProbeResult>) {
  const probed: Array<[string, string]> = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    ...inertDiscoveryDeps,
    ...inertModelDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    probeTool: {
      execute: (connectionId, url) => {
        probed.push([connectionId, url]);
        return probe(connectionId, url);
      },
    },
  });
  const send = async (command: ParseResult, protocolVersion?: number) => {
    dispatcher.dispatch(command, (event) => replies.push(event), {
      origin: "http://localhost:3000",
      connectionId: "c1",
      ...(protocolVersion === undefined ? {} : { protocolVersion }),
    });
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { send, probed, replies };
}

const PROBE: ParseResult = {
  ok: true,
  command: { kind: "probeTool", requestId: "probe-1", url: "https://mcp.example/mcp" },
};

describe("CommandDispatcher : tools.probe (#192)", () => {
  it("réponse tools.probed à l'émetteur seul, avec son requestId", async () => {
    const { send, probed, replies } = setup(() =>
      Promise.resolve({ outcome: "open", transport: "http", serverName: "Acme" }),
    );
    await send(PROBE, 20);
    expect(probed).toEqual([["c1", "https://mcp.example/mcp"]]);
    expect(replies).toEqual([
      {
        type: "tools.probed",
        requestId: "probe-1",
        outcome: "open",
        transport: "http",
        serverName: "Acme",
      },
    ]);
  });

  it("version négociée absente : la dernière version, donc acceptée", async () => {
    const { send, replies } = setup(() => Promise.resolve({ outcome: "oauth" }));
    await send(PROBE);
    expect(replies).toEqual([{ type: "tools.probed", requestId: "probe-1", outcome: "oauth" }]);
  });

  it("version négociée 19 : error comme pour une commande inconnue, avec requestId, aucune sonde", async () => {
    const { send, probed, replies } = setup(() => Promise.resolve({ outcome: "oauth" }));
    await send(PROBE, 19);
    expect(probed).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", requestId: "probe-1" },
    ]);
  });

  it("n'échoue jamais : un rejet donne unreachable, sans le message de l'erreur", async () => {
    const { send, replies } = setup(() => Promise.reject(new Error("SECRET-ERREUR")));
    await send(PROBE, 20);
    expect(replies).toEqual([
      { type: "tools.probed", requestId: "probe-1", outcome: "unreachable" },
    ]);
  });

  it("un champ superflu rendu par le cas d'usage n'atteint pas le message", async () => {
    const { send, replies } = setup(() =>
      Promise.resolve({ outcome: "not_mcp", body: "SECRET-CORPS" } as unknown as ProbeResult),
    );
    await send(PROBE, 20);
    expect(JSON.stringify(replies)).not.toContain("SECRET");
  });

  it("commande illisible : error avec requestId, sans sonde", async () => {
    const { send, probed, replies } = setup(() => Promise.resolve({ outcome: "oauth" }));
    await send({ ok: false, error: "tools.probe : url invalide", requestId: "probe-1" }, 20);
    expect(probed).toEqual([]);
    expect(replies).toEqual([
      {
        type: "error",
        message: "commande invalide : tools.probe : url invalide",
        requestId: "probe-1",
      },
    ]);
  });
});
