import type { ResolvedSettings } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { UserMcpPolicy, type InstalledPluginsRead } from "./user-mcp-policy";

const resolved = (
  effective: Record<string, unknown>,
  didNotLoad: false | Array<"profile" | "registry" | "file"> = false,
  withMachinePolicy = true,
): ResolvedSettings =>
  ({
    effective,
    provenance: {},
    sources: [],
    ...(withMachinePolicy ? { machinePolicy: { didNotLoad } } : {}),
  }) as unknown as ResolvedSettings;

const LOCKED = { allowManagedHooksOnly: true, allowManagedPermissionRulesOnly: true };

function setup(
  settings: () => Promise<ResolvedSettings>,
  plugins: InstalledPluginsRead = { state: "ok", value: [{ id: "a@m" }] },
) {
  const lines: string[] = [];
  let calls = 0;
  let time = 0;
  const policy = new UserMcpPolicy({
    resolveSettings: () => {
      calls += 1;
      return settings();
    },
    installedPlugins: () => Promise.resolve(plugins),
    log: (line) => lines.push(line),
    now: () => time,
    ttlMs: 1_000,
  });
  return { policy, lines, calls: () => calls, advance: (ms: number) => (time += ms) };
}

describe("UserMcpPolicy : les verrous demandés sont-ils réellement en vigueur ?", () => {
  it("avant toute lecture : isolé (fermé par défaut)", () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)));
    expect(t.policy.snapshot().mode).toBe("isolated");
  });

  it("verrous en vigueur et politique entièrement lue : mode user, plugins installés connus", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)));
    await t.policy.refresh();
    expect(t.policy.snapshot()).toEqual({ mode: "user", plugins: [{ id: "a@m" }] });
    expect(t.lines).toEqual([]);
  });

  it("un niveau géré par l'administrateur écarte nos verrous : isolé, avec une ligne de journal claire", async () => {
    const t = setup(() => Promise.resolve(resolved({ allowManagedHooksOnly: false })));
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("isolated");
    expect(t.lines.join("\n")).toContain("[connecteurs]");
    expect(t.lines.join("\n")).toContain("claude.ai");
  });

  it("un seul des deux verrous en vigueur : isolé", async () => {
    const t = setup(() => Promise.resolve(resolved({ allowManagedHooksOnly: true })));
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("isolated");
  });

  it("l'administrateur pose lui-même les verrous : ils sont en vigueur, mode user", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)));
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("user");
  });

  it("une source de politique non lue (didNotLoad) : on ne sait pas, isolé", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED, ["registry"])));
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("isolated");
  });

  it("un SDK qui ne dit rien de la politique machine : isolé", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED, false, false)));
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("isolated");
  });

  it("lecture des réglages en échec : isolé, la cause (nom seul) est journalisée sans le message", async () => {
    const t = setup(() => Promise.reject(new Error("boom SUPER-SECRET-VALUE-123")));
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("isolated");
    expect(t.lines.join("\n")).toContain("Error");
    expect(t.lines.join("\n")).not.toContain("SUPER-SECRET-VALUE-123");
  });

  it("registre des plugins illisible : on ne peut pas les neutraliser, isolé", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)), { state: "invalid" });
    await t.policy.refresh();
    expect(t.policy.snapshot().mode).toBe("isolated");
  });

  it("registre des plugins absent : aucun plugin à neutraliser, mode user", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)), { state: "absent" });
    await t.policy.refresh();
    expect(t.policy.snapshot()).toEqual({ mode: "user", plugins: [] });
  });

  it("ensureFresh : relit seulement si la dernière lecture est plus vieille que le délai", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)));
    await t.policy.ensureFresh();
    await t.policy.ensureFresh();
    expect(t.calls()).toBe(1);
    t.advance(1_000);
    await t.policy.ensureFresh();
    expect(t.calls()).toBe(2);
  });

  it("refresh simultanés : une seule lecture", async () => {
    const t = setup(() => Promise.resolve(resolved(LOCKED)));
    await Promise.all([t.policy.refresh(), t.policy.refresh()]);
    expect(t.calls()).toBe(1);
  });

  it("une lecture qui ne se termine pas : isolé au délai, le démarrage n'est pas bloqué", async () => {
    const lines: string[] = [];
    const policy = new UserMcpPolicy({
      resolveSettings: () => new Promise<ResolvedSettings>(() => {}),
      installedPlugins: () => Promise.resolve({ state: "absent" }),
      log: (line) => lines.push(line),
      readTimeoutMs: 20,
    });
    await policy.refresh();
    expect(policy.snapshot().mode).toBe("isolated");
    expect(lines.join("\n")).toContain("n'a pas pu être lue");
  });

  it("le journal n'est écrit qu'au changement de mode", async () => {
    const t = setup(() => Promise.resolve(resolved({})));
    await t.policy.refresh();
    t.advance(2_000);
    await t.policy.refresh();
    expect(t.lines).toHaveLength(1);
  });
});
