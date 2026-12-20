import { describe, expect, it, vi } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

const signal = () => new AbortController().signal;
const ask = (tool: string, input: Record<string, unknown> = {}) => ({
  tool,
  input,
  toolUseId: "u1",
});

function started(opts: { requestableTools?: string[]; allowedTools?: string[] }) {
  const h = createHarness();
  h.core.assignTask.execute(
    assignCommand({
      spec: {
        toolApproval: "ask_always",
        allowedTools: opts.allowedTools ?? ["Read"],
        ...(opts.requestableTools ? { requestableTools: opts.requestableTools } : {}),
      },
    }),
  );
  const { callbacks } = h.launcher.launches[0]!;
  callbacks.reportMcpServers([
    { name: "slack", status: "connected", source: "user", readOnlyTools: [] },
    { name: "claude.ai Figma", status: "connected", source: "claudeai", readOnlyTools: [] },
    { name: "compta", status: "connected", source: "project", readOnlyTools: [] },
  ]);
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
  it("connecteur : l'appel suivant du même serveur passe sans demande, pour la session", async () => {
    const s = started({});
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

  it("connecteur claude.ai : le serveur s'ouvre sous son nom normalisé, les autres restent demandés", async () => {
    const s = started({});
    await s.alwaysAllow("mcp__claude_ai_Figma__whoami");
    expect(await s.callbacks.guard({ tool: "mcp__claude_ai_Figma__create", input: {} })).toEqual({
      decision: "none",
    });
    expect(await s.callbacks.guard({ tool: "mcp__slack__post", input: {} })).toEqual({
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

  it("serveur inconnu ou d'une source non admise : jamais ouvert", async () => {
    const s = started({});
    // Jamais vu par la session : refusé net, il n'y a rien à ouvrir (fermé par défaut).
    expect(await s.callbacks.guard({ tool: "mcp__pirate__x", input: {} })).toMatchObject({
      decision: "deny",
    });
    expect(await s.callbacks.askPermission(ask("mcp__pirate__x"), signal())).toMatchObject({
      behavior: "deny",
    });
    // Source `project` : refusé net, sans même une demande à ouvrir.
    expect(await s.callbacks.guard({ tool: "mcp__compta__x", input: {} })).toMatchObject({
      decision: "deny",
    });
    expect(await s.callbacks.askPermission(ask("mcp__compta__x"), signal())).toMatchObject({
      behavior: "deny",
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
