import type { WarmQuery } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { StartupFn } from "./claude-model-catalog";
import { ClaudeUsageApiSource } from "./claude-usage-source";

const subscription = { tokenSource: "claude.ai", apiProvider: "firstParty" };

function fakeStartup(opts: { account?: unknown; usage?: unknown; failUsage?: boolean }) {
  const usageCalls: unknown[] = [];
  let queryCloses = 0;
  let prompts = 0;
  const startupFn: StartupFn = async () =>
    ({
      close: () => {},
      query: (prompt: AsyncIterable<unknown>) => {
        void prompt[Symbol.asyncIterator]()
          .next()
          .then((r) => {
            if (!r.done) prompts += 1;
          });
        return {
          close: () => {
            queryCloses += 1;
          },
          initializationResult: async () => ({ models: [], account: opts.account ?? subscription }),
          usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async (o: unknown) => {
            usageCalls.push(o);
            if (opts.failUsage) throw new Error("API expérimentale retirée");
            return opts.usage;
          },
        };
      },
    }) as unknown as WarmQuery;
  return { startupFn, usageCalls, queryCloses: () => queryCloses, prompts: () => prompts };
}

const noRemove = async () => {};

describe("ClaudeUsageApiSource (#15)", () => {
  it("convertit l'API /usage : pourcentage 0–100 en fraction, date ISO en secondes", async () => {
    const f = fakeStartup({
      usage: {
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 42, resets_at: "2023-11-14T22:13:20.000Z" },
          seven_day: { utilization: 29, resets_at: null },
          seven_day_opus: { utilization: 90, resets_at: "2023-11-15T00:00:00.000Z" },
          seven_day_sonnet: null,
          extra_usage: { is_enabled: false },
        },
      },
    });
    const reading = await new ClaudeUsageApiSource(f.startupFn, noRemove).read();
    expect(reading).toEqual({
      kind: "readings",
      readings: [
        { limit: "five_hour", utilization: 0.42, resetsAt: 1_700_000_000 },
        { limit: "seven_day", utilization: 0.29 },
        { limit: "seven_day_scoped", utilization: 0.9, resetsAt: 1_700_006_400 },
      ],
    });
  });

  it("n'envoie aucun prompt, ne scanne pas les transcriptions et ferme la CLI", async () => {
    const f = fakeStartup({ usage: { rate_limits_available: true, rate_limits: {} } });
    await new ClaudeUsageApiSource(f.startupFn, noRemove).read();
    expect(f.prompts()).toBe(0);
    expect(f.usageCalls).toEqual([{ skipBehaviors: true }]);
    expect(f.queryCloses()).toBe(1);
  });

  it("abonnement avec rate_limits_available faux (jeton setup-token) : rien appris, pas « indisponible »", async () => {
    const f = fakeStartup({ usage: { rate_limits_available: false, rate_limits: null } });
    await expect(new ClaudeUsageApiSource(f.startupFn, noRemove).read()).rejects.toThrow();
  });

  it("arrêt demandé pendant la lecture : la CLI est fermée et la lecture rejette", async () => {
    const stop = new AbortController();
    let queryCloses = 0;
    let markReading!: () => void;
    const reading = new Promise<void>((resolve) => (markReading = resolve));
    const startupFn: StartupFn = async () =>
      ({
        close: () => {},
        query: () => ({
          close: () => {
            queryCloses += 1;
          },
          initializationResult: () => {
            markReading();
            return new Promise(() => {});
          },
        }),
      }) as unknown as WarmQuery;
    const read = new ClaudeUsageApiSource(startupFn, noRemove).read(stop.signal);
    // Attendre le vrai début de la lecture (précédée d'un mkdtemp sur disque), pas un délai fixe.
    await reading;
    stop.abort();
    await expect(read).rejects.toThrow();
    expect(queryCloses).toBe(1);
  });

  it("le dossier temporaire porte le préfixe open-space-idle-", async () => {
    let cwd: string | undefined;
    const startupFn: StartupFn = async (params) => {
      cwd = params?.options?.cwd;
      throw new Error("stop");
    };
    await new ClaudeUsageApiSource(startupFn, noRemove).read().catch(() => {});
    expect(cwd).toContain("open-space-idle-");
  });

  it("clé d'API ou fournisseur externe : indisponible, sans interroger l'API /usage", async () => {
    for (const account of [{ apiKeySource: "ANTHROPIC_API_KEY" }, { apiProvider: "bedrock" }]) {
      const f = fakeStartup({ account });
      expect(await new ClaudeUsageApiSource(f.startupFn, noRemove).read()).toEqual({
        kind: "unavailable",
      });
      expect(f.usageCalls).toEqual([]);
    }
  });

  it("non connecté : rien appris (rejette)", async () => {
    const f = fakeStartup({ account: { apiProvider: "firstParty" } });
    await expect(new ClaudeUsageApiSource(f.startupFn, noRemove).read()).rejects.toThrow();
    expect(f.queryCloses()).toBe(1);
  });

  it("échec de l'API expérimentale : rejette, la CLI est fermée", async () => {
    const f = fakeStartup({ failUsage: true });
    await expect(new ClaudeUsageApiSource(f.startupFn, noRemove).read()).rejects.toThrow();
    expect(f.queryCloses()).toBe(1);
  });

  it("réponse inattendue : rejette plutôt que d'inventer une utilisation", async () => {
    const f = fakeStartup({ usage: "n'importe quoi" });
    await expect(new ClaudeUsageApiSource(f.startupFn, noRemove).read()).rejects.toThrow();
  });
});
