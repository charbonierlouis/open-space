import type { Options, WarmQuery } from "@anthropic-ai/claude-agent-sdk";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ClaudeModelCatalog,
  MODEL_CATALOG_TIMEOUT_MS,
  type StartupFn,
} from "./claude-model-catalog";

function fakeStartup(opts: {
  models?: unknown[];
  account?: unknown;
  failure?: unknown;
  failRead?: boolean;
  failQuery?: boolean;
}) {
  const calls: Array<{ options?: Options; initializeTimeoutMs?: number; cwdExisted: boolean }> = [];
  let closes = 0;
  let queryCloses = 0;
  let prompts = 0;
  const startupFn: StartupFn = async (params) => {
    calls.push({
      ...params,
      cwdExisted: params?.options?.cwd ? existsSync(params.options.cwd) : false,
    });
    if (opts.failure !== undefined) throw opts.failure;
    return {
      close: () => {
        closes += 1;
      },
      query: (prompt: unknown) => {
        if (opts.failQuery) throw new Error("query impossible");
        // Un message utilisateur = un prompt : le flux d'entrée ne doit rien produire.
        if (typeof prompt === "string") prompts += 1;
        else {
          const iterator = (prompt as AsyncIterable<unknown>)[Symbol.asyncIterator]();
          void iterator.next().then((r) => {
            if (!r.done) prompts += 1;
          });
        }
        return {
          close: () => {
            queryCloses += 1;
          },
          initializationResult: async () => {
            if (opts.failRead) throw new Error("lecture impossible");
            return { models: opts.models ?? [], account: opts.account ?? {} };
          },
        };
      },
    } as unknown as WarmQuery;
  };
  return {
    startupFn,
    calls,
    closes: () => closes,
    queryCloses: () => queryCloses,
    prompts: () => prompts,
  };
}

describe("ClaudeModelCatalog", () => {
  it("lit les lignes du SDK sans envoyer de prompt, puis ferme", async () => {
    const f = fakeStartup({ models: [{ value: "sonnet", displayName: "S", description: "" }] });
    const rows = await new ClaudeModelCatalog(f.startupFn).listModels();
    expect(rows.map((r) => r.value)).toEqual(["sonnet"]);
    expect(f.prompts()).toBe(0);
    // `WarmQuery.close()` est sans effet une fois `query()` appelé : c'est le Query qu'on ferme.
    expect(f.queryCloses()).toBe(1);
    expect(f.closes()).toBe(0);
  });

  it("transmet le modèle réel de chaque ligne quand le SDK le donne (#451)", async () => {
    const f = fakeStartup({
      models: [{ value: "default", resolvedModel: "claude-opus-5-6" }, { value: "haiku" }],
    });
    expect(await new ClaudeModelCatalog(f.startupFn).listModels()).toEqual([
      { value: "default", resolvedModel: "claude-opus-5-6" },
      { value: "haiku" },
    ]);
  });

  it("session minimale : aucun réglage de fichier, ni outil ni MCP, dossier neutre, délai 15 s", async () => {
    const f = fakeStartup({ models: [] });
    await new ClaudeModelCatalog(f.startupFn).listModels();
    const call = f.calls[0]!;
    expect(call.initializeTimeoutMs).toBe(MODEL_CATALOG_TIMEOUT_MS);
    expect(MODEL_CATALOG_TIMEOUT_MS).toBe(15_000);
    expect(call.options).toMatchObject({
      settingSources: [],
      tools: [],
      allowedTools: [],
      mcpServers: {},
      strictMcpConfig: true,
      persistSession: false,
    });
    expect(call.cwdExisted).toBe(true);
    expect(existsSync(call.options!.cwd!)).toBe(false);
  });

  it("ferme et supprime le dossier même si la lecture échoue", async () => {
    const f = fakeStartup({ failRead: true });
    await expect(new ClaudeModelCatalog(f.startupFn).listModels()).rejects.toThrow();
    expect(f.queryCloses()).toBe(1);
    expect(existsSync(f.calls[0]!.options!.cwd!)).toBe(false);
  });

  it("ferme le WarmQuery seulement si query() lève", async () => {
    const f = fakeStartup({ failQuery: true });
    await expect(new ClaudeModelCatalog(f.startupFn).listModels()).rejects.toThrow(
      "query impossible",
    );
    expect(f.closes()).toBe(1);
    expect(f.queryCloses()).toBe(0);
  });

  it("un échec de suppression du dossier ne fait pas rejeter une lecture réussie", async () => {
    const f = fakeStartup({ models: [{ value: "sonnet" }] });
    const rows = await new ClaudeModelCatalog(f.startupFn, async () => {
      throw new Error("EBUSY");
    }).listModels();
    expect(rows.map((r) => r.value)).toEqual(["sonnet"]);
  });

  it("un démarrage en échec est propagé (le cas d'usage répond unknown)", async () => {
    const f = fakeStartup({ failure: new Error("timeout") });
    await expect(new ClaudeModelCatalog(f.startupFn).listModels()).rejects.toThrow("timeout");
    expect(f.closes()).toBe(0);
  });
});

describe("ClaudeModelCatalog : binaire Claude (#81)", () => {
  it("transmet le binaire Claude configuré au SDK, sinon laisse le SDK le trouver", async () => {
    const withBinary = fakeStartup({ models: [] });
    await new ClaudeModelCatalog(withBinary.startupFn, undefined, {
      claudeExecutable: "/app/claude",
    }).listModels();
    expect(withBinary.calls[0]!.options?.pathToClaudeCodeExecutable).toBe("/app/claude");
    const without = fakeStartup({ models: [] });
    await new ClaudeModelCatalog(without.startupFn).listModels();
    expect(without.calls[0]!.options).not.toHaveProperty("pathToClaudeCodeExecutable");
  });
});

describe("ClaudeModelCatalog.readAccount (#157)", () => {
  it("lit les champs d'identification du compte sans prompt ni e-mail, puis ferme", async () => {
    const f = fakeStartup({
      account: {
        email: "secret@example.com",
        tokenSource: "claude.ai",
        apiProvider: "firstParty",
        subscriptionType: "max",
      },
    });
    const account = await new ClaudeModelCatalog(f.startupFn).readAccount();
    expect(account).toEqual({
      tokenSource: "claude.ai",
      apiProvider: "firstParty",
      subscriptionType: "max",
      hasEmail: true,
      hasOrganization: false,
    });
    expect(JSON.stringify(account)).not.toContain("secret@example.com");
    expect(f.prompts()).toBe(0);
    expect(f.queryCloses()).toBe(1);
  });

  it("propage l'échec de la poignée de main (le cas d'usage répond unknown)", async () => {
    const f = fakeStartup({ failRead: true });
    await expect(new ClaudeModelCatalog(f.startupFn).readAccount()).rejects.toThrow();
    expect(f.queryCloses()).toBe(1);
  });
});
