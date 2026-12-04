import { describe, expect, it, vi } from "vitest";
import type { ToolRef } from "../domain/tools/tool-ref";
import { assignCommand, createHarness } from "../testing/session-harness";
import { remoteRef, stdioRef } from "../testing/tool-harness";

function linkAll(h: ReturnType<typeof createHarness>, refs: ToolRef[]): void {
  for (const ref of refs) {
    const inspection = h.tools.core.inspector.inspect(ref);
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.tools.registry.approve(ref.id, inspection.fingerprint);
  }
}

describe("AssignTask — outils de la session (#117)", () => {
  it("sans outils : session inchangée (aucun outil, pas d'unavailableTools)", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    expect(h.launcher.launches[0]!.request.tools).toEqual([]);
    expect(h.launcher.launches[0]!.request.unavailableTools).toEqual([]);
    expect(h.publisher.ofKind("TaskStarted")[0]).not.toHaveProperty("unavailableTools");
  });

  it("outils reliés : la session ne reçoit que ceux-là, avec leur configuration", () => {
    const h = createHarness();
    linkAll(h, [stdioRef()]);
    h.core.assignTask.execute(assignCommand({ tools: [stdioRef()] }));
    expect(h.launcher.launches[0]!.request.tools).toEqual([
      expect.objectContaining({ kind: "stdio", id: "github", command: "/usr/bin/npx" }),
    ]);
    expect(h.publisher.ofKind("TaskStarted")[0]).not.toHaveProperty("unavailableTools");
  });

  it("outils non reliés : la session démarre quand même, task.started les liste, l'agent est informé", () => {
    const h = createHarness();
    linkAll(h, [stdioRef()]);
    h.core.assignTask.execute(assignCommand({ tools: [stdioRef(), remoteRef()] }));
    const { request } = h.launcher.launches[0]!;
    expect(request.tools.map((t) => t.id)).toEqual(["github"]);
    expect(request.unavailableTools).toEqual([{ toolId: "slack", status: "unlinked" }]);
    expect(h.publisher.ofKind("TaskStarted")[0]).toMatchObject({
      unavailableTools: [{ toolId: "slack", status: "unlinked" }],
    });
  });

  it("n'affiche jamais d'invite et n'autorise rien", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ tools: [stdioRef(), remoteRef()] }));
    expect(h.tools.consent.asked).toHaveLength(0);
    expect(h.tools.registry.approvals.size).toBe(0);
    expect(h.publisher.ofKind("ToolStatusChanged")).toEqual([]);
  });

  it("un agent sans Slack dans sa liste ne reçoit aucun outil mcp__slack__*", () => {
    const h = createHarness();
    linkAll(h, [stdioRef(), remoteRef()]);
    h.core.assignTask.execute(assignCommand({ tools: [stdioRef()] }));
    expect(h.launcher.launches[0]!.request.tools.map((t) => t.id)).toEqual(["github"]);
  });

  it("tâche refusée (agent occupé) : aucune sélection d'outils", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.core.assignTask.execute(
      assignCommand({ taskId: "t2", attemptId: "at2", tools: [stdioRef()] }),
    );
    expect(h.publisher.ofKind("TaskRejected")).toHaveLength(1);
    expect(h.launcher.launches).toHaveLength(1);
  });
});

describe("AssignTask — permissions des outils de connecteurs", () => {
  async function started(
    toolApproval: "ask_always" | "auto_read_only",
    allowedTools: string[] = [],
  ) {
    const h = createHarness();
    linkAll(h, [remoteRef()]);
    h.core.assignTask.execute(
      assignCommand({ tools: [remoteRef()], spec: { toolApproval, allowedTools } }),
    );
    const { callbacks } = h.launcher.launches[0]!;
    callbacks.reportMcpServers([{ name: "slack", status: "connected", readOnlyTools: ["search"] }]);
    return { h, callbacks, launch: h.launcher.launches[0]! };
  }

  it("outil MCP ni autorisé ni en lecture seule : demande à l'utilisateur", async () => {
    const { h, callbacks } = await started("auto_read_only");
    expect(await callbacks.guard({ tool: "mcp__slack__post", input: {} })).toEqual({
      decision: "ask",
    });
    const pending = callbacks.askPermission(
      { tool: "mcp__slack__post", input: { text: "x" }, toolUseId: "u1" },
      new AbortController().signal,
    );
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    void pending;
  });

  it("annoté lecture seule + auto_read_only : exécuté sans demande", async () => {
    const { h, callbacks } = await started("auto_read_only");
    const verdict = await callbacks.askPermission(
      { tool: "mcp__slack__search", input: {}, toolUseId: "u1" },
      new AbortController().signal,
    );
    expect(verdict).toEqual({ behavior: "allow" });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("annoté lecture seule mais politique ask_always : demande", async () => {
    const { h, callbacks } = await started("ask_always");
    void callbacks.askPermission(
      { tool: "mcp__slack__search", input: {}, toolUseId: "u1" },
      new AbortController().signal,
    );
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("dans allowedTools : exécuté sans demande (décision de la garde inchangée)", async () => {
    const { callbacks } = await started("ask_always", ["mcp__slack__post"]);
    expect(await callbacks.guard({ tool: "mcp__slack__post", input: {} })).toEqual({
      decision: "none",
    });
  });

  it("une annotation d'un serveur non relié ou du serveur de verdict n'auto-approuve rien", async () => {
    const { h, callbacks } = await started("auto_read_only");
    callbacks.reportMcpServers([
      { name: "open_space", status: "connected", readOnlyTools: ["submit_verdict"] },
      { name: "pirate", status: "connected", readOnlyTools: ["tout"] },
    ]);
    void callbacks.askPermission(
      { tool: "mcp__pirate__tout", input: {}, toolUseId: "u1" },
      new AbortController().signal,
    );
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("un serveur en panne est signalé par tool.status", async () => {
    const { h, callbacks } = await started("ask_always");
    callbacks.reportMcpServers([{ name: "slack", status: "failed", readOnlyTools: [] }]);
    expect(h.publisher.ofKind("ToolStatusChanged").at(-1)!.report).toMatchObject({
      toolId: "slack",
      status: "unreachable",
    });
  });
});
