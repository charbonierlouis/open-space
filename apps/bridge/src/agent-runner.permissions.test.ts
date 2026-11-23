import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  MAX_PERMISSION_TITLE_LENGTH,
  PERMISSION_TIMEOUT_MS,
  type BridgeEvent,
} from "@open-space/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentRunner, permissionTitle, type QueryFn, type TaskAssignCommand } from "./agent-runner";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-perm-")));
  mkdirSync(path.join(root, "projet"));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const assign = (over: Partial<TaskAssignCommand> = {}): TaskAssignCommand => ({
  type: "task.assign",
  taskId: "t1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "go",
  ...over,
});

const success = {
  type: "result",
  subtype: "success",
  is_error: false,
  result: "fini",
  duration_ms: 1,
  num_turns: 1,
  total_cost_usd: 0,
  usage: {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
};

/** Faux `query()` piloté à la main (ne réagit pas à l'abort). */
function setup() {
  const events: BridgeEvent[] = [];
  const calls: Array<{ options?: Options }> = [];
  const handles: Array<{ push: (m: unknown) => void; end: () => void }> = [];
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    const queue: Array<{ end: boolean; value?: unknown }> = [];
    let wake: (() => void) | undefined;
    const put = (item: (typeof queue)[number]) => {
      queue.push(item);
      wake?.();
    };
    handles.push({
      push: (value) => put({ end: false, value }),
      end: () => put({ end: true }),
    });
    async function* gen() {
      for (;;) {
        while (queue.length === 0) await new Promise<void>((r) => (wake = r));
        const item = queue.shift()!;
        if (item.end) return;
        yield item.value as SDKMessage;
      }
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
  const runner = new AgentRunner({
    workspaceRoot: root,
    maxConcurrentAgents: 3,
    emit: (e) => events.push(e),
    queryFn,
  });
  const canUseTool = (index = 0) => calls[index]!.options!.canUseTool!;
  /** Appelle `canUseTool` comme le ferait le SDK. */
  const ask = (
    tool: string,
    input: Record<string, unknown>,
    over: { signal?: AbortSignal; toolUseID?: string; index?: number } = {},
  ) =>
    canUseTool(over.index ?? 0)(tool, input, {
      signal: over.signal ?? new AbortController().signal,
      toolUseID: over.toolUseID ?? "u1",
    } as Parameters<ReturnType<typeof canUseTool>>[2]);
  const requests = () =>
    events.filter(
      (e): e is Extract<BridgeEvent, { type: "permission.request" }> =>
        e.type === "permission.request",
    );
  const types = () => events.map((e) => e.type);
  const stop = async () => {
    const done = runner.shutdown();
    handles.forEach((h) => h.end());
    await done;
  };
  return { runner, events, calls, handles, ask, requests, types, stop };
}

describe("permissionTitle", () => {
  it("titres français d'une ligne, tronqués", () => {
    expect(permissionTitle("Bash", { command: "ls -la\n  /tmp" })).toBe("Exécuter : ls -la /tmp");
    expect(permissionTitle("Edit", { file_path: "a.ts" })).toBe("Modifier a.ts");
    expect(permissionTitle("Write", { file_path: "b.ts" })).toBe("Écrire b.ts");
    expect(permissionTitle("Read", { file_path: "c.ts" })).toBe("Lire c.ts");
    expect(permissionTitle("WebFetch", { url: "https://x" })).toBe("Utiliser WebFetch");
    expect(permissionTitle("Bash", {})).toBe("Utiliser Bash");
    expect(permissionTitle("Bash", { command: "x".repeat(1000) }).length).toBe(
      MAX_PERMISSION_TITLE_LENGTH,
    );
  });
});

describe("canUseTool : demande à l'utilisateur", () => {
  it("émet waiting_permission puis permission.request ; allow → entrée originale", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.events.length = 0;
    const longCommand = `echo ${"x".repeat(9000)}`;
    const input = { command: longCommand, description: "Affiche" };
    const decision = ctx.ask("Bash", input, { toolUseID: "tu9" });

    expect(ctx.types()).toEqual(["agent.status", "permission.request"]);
    expect(ctx.events[0]).toMatchObject({
      activity: "waiting_permission",
      taskId: "t1",
      detail: expect.stringContaining("Exécuter : echo"),
    });
    const [request] = ctx.requests();
    expect(request).toMatchObject({
      agentId: "a1",
      taskId: "t1",
      toolUseId: "tu9",
      tool: "Bash",
      truncated: true,
      expiresAt: expect.any(Number),
    });
    expect(request!.title.length).toBeLessThanOrEqual(MAX_PERMISSION_TITLE_LENGTH);
    expect(request!.detail).toContain("Affiche");
    expect((request!.input as { command: string }).command.length).toBeLessThan(longCommand.length);
    expect(ctx.runner.pendingPermissionRequests()).toEqual([request]);

    expect(ctx.runner.respond(request!.requestId, true)).toBe(true);
    await expect(decision).resolves.toEqual({ behavior: "allow", updatedInput: input });
    expect(ctx.events.slice(2)).toEqual([
      expect.objectContaining({
        type: "permission.resolved",
        requestId: request!.requestId,
        taskId: "t1",
        outcome: "allowed",
      }),
      expect.objectContaining({ type: "agent.status", activity: "running_command" }),
    ]);
    expect(ctx.runner.pendingPermissionRequests()).toEqual([]);
    await ctx.stop();
  });

  it("deny avec message de l'utilisateur, ou message par défaut ; retour à thinking", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const first = ctx.ask("Bash", { command: "rm -rf x" });
    ctx.runner.respond(ctx.requests()[0]!.requestId, false, "Trop dangereux");
    await expect(first).resolves.toEqual({ behavior: "deny", message: "Trop dangereux" });
    expect(ctx.events.at(-1)).toMatchObject({ type: "agent.status", activity: "thinking" });
    expect(ctx.events.at(-2)).toMatchObject({ type: "permission.resolved", outcome: "denied" });

    const second = ctx.ask("Write", { file_path: "a" });
    ctx.runner.respond(ctx.requests()[1]!.requestId, false);
    await expect(second).resolves.toEqual({
      behavior: "deny",
      message: "L'utilisateur a refusé cette action.",
    });
    await ctx.stop();
  });

  it("double réponse : la première l'emporte, la seconde renvoie false", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const decision = ctx.ask("Bash", { command: "ls" });
    const id = ctx.requests()[0]!.requestId;
    expect(ctx.runner.respond(id, false)).toBe(true);
    expect(ctx.runner.respond(id, true)).toBe(false);
    expect(ctx.runner.respond("inconnu", true)).toBe(false);
    await expect(decision).resolves.toMatchObject({ behavior: "deny" });
    expect(ctx.events.filter((e) => e.type === "permission.resolved")).toHaveLength(1);
    await ctx.stop();
  });

  it("plusieurs demandes en parallèle : statut rétabli à la dernière résolution seulement", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const a = ctx.ask("Bash", { command: "ls" }, { toolUseID: "u1" });
    const b = ctx.ask("Write", { file_path: "x" }, { toolUseID: "u2" });
    const [ra, rb] = ctx.requests();
    expect(ra!.requestId).not.toBe(rb!.requestId);
    expect(ctx.runner.pendingPermissionRequests()).toHaveLength(2);

    const statusCount = () => ctx.events.filter((e) => e.type === "agent.status").length;
    const before = statusCount();
    ctx.runner.respond(rb!.requestId, true);
    // Une demande attend encore : pas de changement de statut.
    expect(statusCount()).toBe(before);
    ctx.runner.respond(ra!.requestId, false);
    expect(statusCount()).toBe(before + 1);
    await expect(a).resolves.toMatchObject({ behavior: "deny" });
    await expect(b).resolves.toMatchObject({ behavior: "allow" });
    await ctx.stop();
  });

  it("timeout : permission.resolved timeout et refus qui interdit de réessayer", async () => {
    vi.useFakeTimers();
    const ctx = setup();
    ctx.runner.assign(assign());
    const decision = ctx.ask("Bash", { command: "ls" });
    const request = ctx.requests()[0]!;
    expect(request.expiresAt).toBe(Date.now() + PERMISSION_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(PERMISSION_TIMEOUT_MS);
    await expect(decision).resolves.toMatchObject({
      behavior: "deny",
      message: expect.stringContaining("Ne réessaie pas"),
    });
    expect(ctx.events).toContainEqual(
      expect.objectContaining({
        type: "permission.resolved",
        requestId: request.requestId,
        outcome: "timeout",
      }),
    );
    expect(ctx.events.at(-1)).toMatchObject({ type: "agent.status", activity: "thinking" });
    expect(ctx.runner.respond(request.requestId, true)).toBe(false);
    await ctx.stop();
  });

  it("signal déjà annulé : refus immédiat sans demande", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const controller = new AbortController();
    controller.abort();
    await expect(
      ctx.ask("Bash", { command: "ls" }, { signal: controller.signal }),
    ).resolves.toMatchObject({ behavior: "deny" });
    expect(ctx.requests()).toHaveLength(0);
    await ctx.stop();
  });

  it("abort du SDK pendant l'attente : resolved cancelled, refus, pas de statut", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const controller = new AbortController();
    const decision = ctx.ask("Bash", { command: "ls" }, { signal: controller.signal });
    const request = ctx.requests()[0]!;
    const count = ctx.events.length;
    controller.abort();
    await expect(decision).resolves.toMatchObject({ behavior: "deny" });
    expect(ctx.events.slice(count)).toEqual([
      expect.objectContaining({ type: "permission.resolved", outcome: "cancelled" }),
    ]);
    expect(ctx.runner.respond(request.requestId, true)).toBe(false);
    await ctx.stop();
  });

  it("interrupt : resolved cancelled AVANT task.failed", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const decision = ctx.ask("Bash", { command: "ls" });
    ctx.runner.interrupt("a1");
    await expect(decision).resolves.toMatchObject({ behavior: "deny" });
    const types = ctx.types();
    expect(types.indexOf("permission.resolved")).toBeGreaterThan(-1);
    expect(types.indexOf("permission.resolved")).toBeLessThan(types.indexOf("task.failed"));
    expect(ctx.events[types.indexOf("permission.resolved")]).toMatchObject({
      outcome: "cancelled",
    });
    expect(ctx.runner.pendingPermissionRequests()).toEqual([]);
    await ctx.stop();
  });

  it("fin de tâche avec une demande en attente : cancelled avant task.completed", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const decision = ctx.ask("Bash", { command: "ls" });
    ctx.handles[0]!.push(success);
    await vi.waitFor(() => expect(ctx.types()).toContain("task.completed"));
    const types = ctx.types();
    expect(types.indexOf("permission.resolved")).toBeLessThan(types.indexOf("task.completed"));
    await expect(decision).resolves.toMatchObject({ behavior: "deny" });
    // Une demande tardive après la fin est refusée sans rien émettre.
    const count = ctx.events.length;
    await expect(ctx.ask("Bash", { command: "ls" })).resolves.toMatchObject({ behavior: "deny" });
    expect(ctx.events.length).toBe(count);
    await ctx.stop();
  });
});
