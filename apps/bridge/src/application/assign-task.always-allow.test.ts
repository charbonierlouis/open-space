import type { ConnectorLevels } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { ToolRef } from "../domain/tools/tool-ref";
import { assignCommand, createHarness } from "../testing/session-harness";
import { remoteRef } from "../testing/tool-harness";

const signal = () => new AbortController().signal;
const ask = (tool: string, input: Record<string, unknown> = {}) => ({
  tool,
  input,
  toolUseId: "u1",
});

function started(opts: {
  connectorLevels?: ConnectorLevels;
  requestableTools?: string[];
  allowedTools?: string[];
}) {
  const h = createHarness();
  const ref: ToolRef = remoteRef();
  const inspection = h.tools.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  h.tools.registry.approve(ref.id, inspection.fingerprint);
  h.core.assignTask.execute(
    assignCommand({
      tools: [ref],
      spec: {
        toolApproval: "ask_always",
        allowedTools: opts.allowedTools ?? ["Read"],
        ...(opts.connectorLevels ? { connectorLevels: opts.connectorLevels } : {}),
        ...(opts.requestableTools ? { requestableTools: opts.requestableTools } : {}),
      },
    }),
  );
  const { callbacks } = h.launcher.launches[0]!;
  callbacks.reportMcpServers([{ name: "slack", status: "connected", readOnlyTools: [] }]);
  let n = 0;
  /** Demande l'outil, puis répond « Toujours autoriser » à cette demande. */
  const alwaysAllow = async (tool: string, input: Record<string, unknown> = {}) => {
    void callbacks.askPermission(ask(tool, input), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(n + 1));
    n += 1;
    expect(h.core.respondToPermission.execute(`req-${n}`, true, undefined, true)).toBe(true);
  };
  const requestedCount = () => h.publisher.ofKind("PermissionRequested").length;
  return { h, callbacks, alwaysAllow, requestedCount };
}

describe("AssignTask : « Toujours autoriser » pendant la session (#207)", () => {
  it("connecteur sur ask : l'appel suivant du connecteur passe sans demande", async () => {
    const s = started({ connectorLevels: { slack: "ask" } });
    await s.alwaysAllow("mcp__slack__post");
    const before = s.requestedCount();
    expect(await s.callbacks.guard({ tool: "mcp__slack__other", input: {} })).toEqual({
      decision: "none",
    });
    expect(await s.callbacks.askPermission(ask("mcp__slack__other"), signal())).toEqual({
      behavior: "allow",
    });
    expect(s.requestedCount()).toBe(before);
  });

  it("sans niveaux d'origine : le connecteur passe en auto, les autres suivent la règle par défaut", async () => {
    const s = started({});
    await s.alwaysAllow("mcp__slack__post");
    expect(await s.callbacks.guard({ tool: "mcp__slack__post", input: {} })).toEqual({
      decision: "none",
    });
    // Un serveur non relié reste demandé.
    expect(await s.callbacks.guard({ tool: "mcp__pirate__x", input: {} })).toEqual({
      decision: "ask",
    });
  });

  it("Bash : les commandes suivantes passent sans demande, pas les fichiers à modifier", async () => {
    const s = started({});
    await s.alwaysAllow("Bash", { command: "ls" });
    expect(await s.callbacks.guard({ tool: "Bash", input: { command: "pwd" } })).toEqual({
      decision: "none",
    });
    expect(await s.callbacks.askPermission(ask("Bash", { command: "pwd" }), signal())).toEqual({
      behavior: "allow",
    });
    expect(
      await s.callbacks.guard({ tool: "Write", input: { file_path: "a.txt", content: "x" } }),
    ).toEqual({ decision: "ask" });
  });

  it("ne dure que pour la session : une autre tâche de l'agent repart des réglages d'origine", async () => {
    const s = started({});
    await s.alwaysAllow("Bash", { command: "ls" });
    s.h.core.assignTask.execute(
      assignCommand({ taskId: "t2", attemptId: "at2", spec: { agentId: "a2" } }),
    );
    const second = s.h.launcher.launches[1]!.callbacks;
    expect(await second.guard({ tool: "Bash", input: { command: "ls" } })).toEqual({
      decision: "ask",
    });
  });

  it("web : reste demandé", async () => {
    const s = started({});
    await s.alwaysAllow("WebFetch", { url: "https://exemple.fr" });
    expect(
      await s.callbacks.guard({ tool: "WebFetch", input: { url: "https://exemple.fr" } }),
    ).toEqual({ decision: "ask" });
  });

  it("connecteur non relié : reste demandé", async () => {
    const s = started({ connectorLevels: { pirate: "ask" } });
    await s.alwaysAllow("mcp__pirate__x");
    expect(await s.callbacks.guard({ tool: "mcp__pirate__x", input: {} })).toEqual({
      decision: "ask",
    });
  });

  it("fichier auto-exécuté : accord simple, le même outil reste demandé", async () => {
    const s = started({});
    await s.alwaysAllow("Write", { file_path: ".vscode/tasks.json", content: "x" });
    expect(
      await s.callbacks.guard({ tool: "Write", input: { file_path: "a.txt", content: "x" } }),
    ).toEqual({ decision: "ask" });
    expect(
      await s.callbacks.guard({
        tool: "Write",
        input: { file_path: ".vscode/tasks.json", content: "x" },
      }),
    ).toEqual({ decision: "ask" });
  });

  it("fichier auto-exécuté après un relèvement : reste demandé", async () => {
    const s = started({});
    await s.alwaysAllow("Write", { file_path: "a.txt", content: "x" });
    expect(
      await s.callbacks.guard({ tool: "Write", input: { file_path: "b.txt", content: "x" } }),
    ).toEqual({ decision: "none" });
    expect(
      await s.callbacks.guard({
        tool: "Write",
        input: { file_path: ".vscode/tasks.json", content: "x" },
      }),
    ).toEqual({ decision: "ask" });
  });

  it("ne rend jamais permis un outil interdit", async () => {
    const s = started({ requestableTools: ["Bash"] });
    await s.alwaysAllow("Bash", { command: "ls" });
    expect(await s.callbacks.guard({ tool: "PowerShell", input: {} })).toMatchObject({
      decision: "deny",
    });
  });

  it("un refus ne relève rien, même avec le drapeau", async () => {
    const s = started({});
    void s.callbacks.askPermission(ask("Bash", { command: "ls" }), signal());
    await vi.waitFor(() => expect(s.requestedCount()).toBe(1));
    expect(s.h.core.respondToPermission.execute("req-1", false, "non", true)).toBe(true);
    expect(await s.callbacks.guard({ tool: "Bash", input: { command: "ls" } })).toEqual({
      decision: "ask",
    });
  });

  it("un accord simple ne relève rien", async () => {
    const s = started({});
    void s.callbacks.askPermission(ask("Bash", { command: "ls" }), signal());
    await vi.waitFor(() => expect(s.requestedCount()).toBe(1));
    s.h.core.respondToPermission.execute("req-1", true);
    expect(await s.callbacks.guard({ tool: "Bash", input: { command: "ls" } })).toEqual({
      decision: "ask",
    });
  });
});

describe("AssignTask : askPermission suit la décision de la garde (#207)", () => {
  it("décision none : accordé sans demande", async () => {
    const s = started({});
    expect(await s.callbacks.askPermission(ask("Read", { file_path: "a.txt" }), signal())).toEqual({
      behavior: "allow",
    });
    expect(s.requestedCount()).toBe(0);
  });

  it("refus de la garde : refus avec sa raison, sans demande", async () => {
    const s = started({});
    const verdict = await s.callbacks.askPermission(
      ask("Read", { file_path: "/etc/passwd" }),
      signal(),
    );
    expect(verdict).toMatchObject({ behavior: "deny" });
    expect(s.requestedCount()).toBe(0);
  });
});
