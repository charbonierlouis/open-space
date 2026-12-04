import type { Options, WarmQuery } from "@anthropic-ai/claude-agent-sdk";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ClaudeModelCatalog,
  MODEL_CATALOG_TIMEOUT_MS,
  type StartupFn,
} from "./claude-model-catalog";

function fakeStartup(opts: { models?: unknown[]; failure?: unknown; failRead?: boolean }) {
  const calls: Array<{ options?: Options; initializeTimeoutMs?: number; cwdExisted: boolean }> = [];
  let closes = 0;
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
        // Un message utilisateur = un prompt : le flux d'entrée ne doit rien produire.
        if (typeof prompt === "string") prompts += 1;
        else {
          const iterator = (prompt as AsyncIterable<unknown>)[Symbol.asyncIterator]();
          void iterator.next().then((r) => {
            if (!r.done) prompts += 1;
          });
        }
        return {
          initializationResult: async () => {
            if (opts.failRead) throw new Error("lecture impossible");
            return { models: opts.models ?? [] };
          },
        };
      },
    } as unknown as WarmQuery;
  };
  return { startupFn, calls, closes: () => closes, prompts: () => prompts };
}

describe("ClaudeModelCatalog", () => {
  it("lit les lignes du SDK sans envoyer de prompt, puis ferme", async () => {
    const f = fakeStartup({ models: [{ value: "sonnet", displayName: "S", description: "" }] });
    const rows = await new ClaudeModelCatalog(f.startupFn).listModels();
    expect(rows.map((r) => r.value)).toEqual(["sonnet"]);
    expect(f.prompts()).toBe(0);
    expect(f.closes()).toBe(1);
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
    expect(f.closes()).toBe(1);
    expect(existsSync(f.calls[0]!.options!.cwd!)).toBe(false);
  });

  it("un démarrage en échec est propagé (le cas d'usage répond unknown)", async () => {
    const f = fakeStartup({ failure: new Error("timeout") });
    await expect(new ClaudeModelCatalog(f.startupFn).listModels()).rejects.toThrow("timeout");
    expect(f.closes()).toBe(0);
  });
});
