import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { DiscoveryOutcome } from "../../domain/tools/discovery/discovery-outcome";
import type { SecretsRequest, SecretsResult } from "../../application/store-discovered-secrets";
import { CommandDispatcher } from "./command-dispatcher";
import type { ParseResult } from "./command-parser";
import {
  inertBrowserDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertModelDeps,
  inertProbeDeps,
  inertUpdateDeps,
  inertClaudeLoginDeps,
  inertAgentActionDeps,
} from "./testing/browser-deps";

const OUTCOME: DiscoveryOutcome = {
  sources: [{ source: "claude_desktop", state: "absent" }],
  entries: [],
  truncated: false,
};

function setup(
  discover: () => Promise<DiscoveryOutcome> = () => Promise.resolve(OUTCOME),
  store: (connectionId: string, entries: readonly SecretsRequest[]) => Promise<SecretsResult[]> = (
    _c,
    entries,
  ) => Promise.resolve(entries.map((e) => ({ ...e, outcome: "stored" as const }))),
) {
  const discovered: string[] = [];
  const stored: Array<[string, readonly SecretsRequest[]]> = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertProbeDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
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
    storeToolSecrets: {
      execute: (connectionId, entries) => {
        stored.push([connectionId, entries]);
        return store(connectionId, entries);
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
  return { send, discovered, stored, replies };
}

const DISCOVER: ParseResult = { ok: true, command: { kind: "discoverTools" } };
const STORE: ParseResult = {
  ok: true,
  command: {
    kind: "storeToolSecrets",
    requestId: "req-1",
    entries: [{ entryId: "e1", toolId: "api" }],
  },
};

describe("CommandDispatcher — tools.discover (#148)", () => {
  it("réponse tools.discovered à l'émetteur seul, pour sa connexion", async () => {
    const { send, discovered, replies } = setup();
    await send(DISCOVER, 16);
    expect(discovered).toEqual(["c1"]);
    expect(replies).toEqual([
      {
        type: "tools.discovered",
        sources: [{ source: "claude_desktop", state: "absent" }],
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

  it("n'échoue jamais : une panne inattendue donne quatre sources illisibles", async () => {
    const { send, replies } = setup(() => Promise.reject(new Error("FAUXSECRET dans le message")));
    await send(DISCOVER, 16);
    expect(replies).toEqual([
      {
        type: "tools.discovered",
        sources: [
          { source: "claude_code_user", state: "unreadable" },
          { source: "claude_code_project", state: "unreadable" },
          { source: "claude_code_plugins", state: "unreadable" },
          { source: "claude_desktop", state: "unreadable" },
        ],
        entries: [],
        truncated: false,
      },
    ]);
    expect(JSON.stringify(replies)).not.toContain("FAUX");
  });
});

describe("CommandDispatcher — tools.store_secrets (#148)", () => {
  it("réponse tools.secrets_stored à l'émetteur seul, avec son requestId", async () => {
    const { send, stored, replies } = setup();
    await send(STORE, 16);
    expect(stored).toEqual([["c1", [{ entryId: "e1", toolId: "api" }]]]);
    expect(replies).toEqual([
      {
        type: "tools.secrets_stored",
        requestId: "req-1",
        results: [{ entryId: "e1", toolId: "api", outcome: "stored" }],
      },
    ]);
  });

  it("version négociée antérieure à 16 : error avec le requestId, rien n'est rangé", async () => {
    const { send, stored, replies } = setup();
    await send(STORE, 15);
    expect(stored).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", requestId: "req-1" },
    ]);
  });

  it("panne inattendue : `failed` pour chaque couple, jamais de détail", async () => {
    const { send, replies } = setup(undefined, () => Promise.reject(new Error("FAUXSECRET")));
    await send(STORE, 16);
    expect(replies).toEqual([
      {
        type: "tools.secrets_stored",
        requestId: "req-1",
        results: [{ entryId: "e1", toolId: "api", outcome: "failed" }],
      },
    ]);
  });

  it("commande refusée à l'analyse : error portant le requestId lisible", async () => {
    const { send, replies } = setup();
    await send(
      { ok: false, error: "tools.store_secrets : entries invalide", requestId: "req-9" },
      16,
    );
    expect(replies).toEqual([
      {
        type: "error",
        message: "commande invalide : tools.store_secrets : entries invalide",
        requestId: "req-9",
      },
    ]);
  });
});
