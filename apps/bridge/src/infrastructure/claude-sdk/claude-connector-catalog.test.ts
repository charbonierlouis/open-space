import type { Options, WarmQuery } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { ClaudeSdkConnectorCatalog } from "./claude-connector-catalog";
import type { StartupFn } from "./idle-query";

type Status = {
  name: string;
  status: string;
  source?: string;
  config?: Record<string, unknown>;
};

/** Faux `startup()` : `mcpServerStatus()` rend les réponses dans l'ordre (la dernière se répète). */
function fakeStartup(answers: Status[][] | Error) {
  const calls: Array<{ options?: Options }> = [];
  let reads = 0;
  let prompts = 0;
  let closed = 0;
  const startupFn: StartupFn = async (params) => {
    calls.push({ ...params });
    return {
      close: () => {},
      query: (prompt: unknown) => {
        const iterator = (prompt as AsyncIterable<unknown>)[Symbol.asyncIterator]();
        void iterator.next().then((r) => {
          if (!r.done) prompts += 1;
        });
        return {
          close: () => {
            closed += 1;
          },
          mcpServerStatus: async () => {
            reads += 1;
            if (answers instanceof Error) throw answers;
            return answers[Math.min(reads - 1, answers.length - 1)] ?? [];
          },
        };
      },
    } as unknown as WarmQuery;
  };
  return { startupFn, calls, reads: () => reads, prompts: () => prompts, closed: () => closed };
}

function catalog(startup: ReturnType<typeof fakeStartup>, extra = {}) {
  const sleeps: number[] = [];
  const adapter = new ClaudeSdkConnectorCatalog(startup.startupFn, () => Promise.resolve(), {
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    ...extra,
  });
  return { adapter, sleeps };
}

const github: Status = {
  name: "github",
  status: "connected",
  source: "user",
  config: { type: "stdio", command: "npx", args: ["-y", "@acme/github"] },
};

describe("ClaudeSdkConnectorCatalog (#290, D1, D3)", () => {
  it("lit les serveurs sans aucun tour de modèle, et ferme la CLI", async () => {
    const s = fakeStartup([[github]]);
    const { adapter } = catalog(s);
    await adapter.read();
    expect(s.prompts()).toBe(0);
    expect(s.closed()).toBe(1);
  });

  it("D3 : réglages utilisateur lus, MCP non strict, crochets de l'utilisateur neutralisés", async () => {
    const s = fakeStartup([[github]]);
    await catalog(s).adapter.read();
    const options = s.calls[0]!.options!;
    expect(options.settingSources).toEqual(["user"]);
    expect(options.strictMcpConfig).not.toBe(true);
    expect(options.managedSettings).toMatchObject({ allowManagedHooksOnly: true });
    expect(options.tools).toEqual([]);
    expect(options.permissionMode).toBe("default");
  });

  it("D3 : verrous gérés et plugins de l'utilisateur coupés pendant la lecture", async () => {
    const s = fakeStartup([[github]]);
    await catalog(s, {
      userMcp: {
        ensureFresh: () => Promise.resolve(),
        snapshot: () => ({ mode: "user", plugins: [{ id: "formatter@outils" }] }),
      },
    }).adapter.read();
    const options = s.calls[0]!.options!;
    expect(options.managedSettings).toEqual({
      allowManagedHooksOnly: true,
      allowManagedPermissionRulesOnly: true,
    });
    expect(options.settings).toEqual({ enabledPlugins: { "formatter@outils": false } });
  });

  it("politique gérée qui ne retient pas nos verrous : lecture isolée, seuls les connecteurs claude.ai", async () => {
    const s = fakeStartup([[github]]);
    await catalog(s, {
      userMcp: {
        ensureFresh: () => Promise.resolve(),
        snapshot: () => ({ mode: "isolated", plugins: [] }),
      },
    }).adapter.read();
    const options = s.calls[0]!.options!;
    expect(options.settingSources).toEqual([]);
    expect(options.strictMcpConfig).toBe(true);
  });

  it("la politique est relue (ensureFresh) AVANT de lire les serveurs", async () => {
    const s = fakeStartup([[github]]);
    const order: string[] = [];
    await catalog(s, {
      userMcp: {
        ensureFresh: async () => {
          order.push("politique");
        },
        snapshot: () => {
          order.push("instantané");
          return { mode: "user", plugins: [] };
        },
      },
    }).adapter.read();
    expect(order).toEqual(["politique", "instantané"]);
  });

  it("rend le serveur brut : nom, état, source, transport, programme ou adresse (jamais les arguments)", async () => {
    const s = fakeStartup([
      [
        github,
        {
          name: "api",
          status: "needs-auth",
          source: "user",
          config: { type: "http", url: "https://api.example.com/mcp" },
        },
        {
          name: "claude.ai Figma",
          status: "connected",
          source: "claudeai",
          config: { type: "claudeai-proxy", url: "https://proxy/x", id: "abc" },
        },
        { name: "sans-config", status: "pending" },
      ],
    ]);
    const servers = await catalog(s).adapter.read();
    expect(servers).toEqual([
      {
        name: "github",
        status: "connected",
        source: "user",
        transport: "stdio",
        command: "npx",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
      {
        name: "api",
        status: "needs-auth",
        source: "user",
        transport: "http",
        url: "https://api.example.com/mcp",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
      {
        name: "claude.ai Figma",
        status: "connected",
        source: "claudeai",
        transport: "claudeai-proxy",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
      { name: "sans-config", status: "pending" },
    ]);
    expect(JSON.stringify(servers)).not.toContain("@acme/github");
  });

  it("relit tant que des serveurs sont en attente, puis encore quelques tours (claude.ai arrive après)", async () => {
    const pending = { name: "claude.ai Figma", status: "pending", source: "claudeai" };
    const done = { ...pending, status: "connected" };
    const s = fakeStartup([[github], [github, pending], [github, done]]);
    const { adapter, sleeps } = catalog(s, { retryDelayMs: 500 });
    const servers = await adapter.read();
    expect(servers.map((x) => x.name)).toEqual(["github", "claude.ai Figma"]);
    expect(servers[1]!.status).toBe("connected");
    // 3 lectures avec changements, puis des lectures identiques jusqu'à la stabilisation.
    expect(s.reads()).toBeGreaterThanOrEqual(5);
    expect(sleeps.every((ms) => ms === 500)).toBe(true);
  });

  it("un serveur qui apparaît tardivement (après une première liste stable) est repris", async () => {
    const late = { name: "claude.ai Slack", status: "connected", source: "claudeai" };
    const s = fakeStartup([[github], [github], [github, late]]);
    const servers = await catalog(s, { stableRounds: 3 }).adapter.read();
    expect(servers.map((x) => x.name)).toContain("claude.ai Slack");
  });

  it("borne le nombre de lectures même si un serveur reste en attente", async () => {
    const s = fakeStartup([[{ name: "lent", status: "pending", source: "user" }]]);
    const servers = await catalog(s, { maxRounds: 4 }).adapter.read();
    expect(s.reads()).toBe(4);
    expect(servers).toEqual([{ name: "lent", status: "pending", source: "user" }]);
  });

  it("une lecture qui échoue rejette (le cas d'usage en fait « indisponible »), CLI fermée", async () => {
    const s = fakeStartup(new Error("lecture impossible"));
    await expect(catalog(s).adapter.read()).rejects.toThrow("lecture impossible");
    expect(s.closed()).toBe(1);
  });

  it("l'arrêt demandé interrompt la lecture", async () => {
    const s = fakeStartup([[{ name: "lent", status: "pending", source: "user" }]]);
    const controller = new AbortController();
    const pending = catalog(s, { maxRounds: 1000 }).adapter.read(controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow();
  });
});
