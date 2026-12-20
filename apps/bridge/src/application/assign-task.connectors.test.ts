import { describe, expect, it, vi } from "vitest";
import { MCP_SERVER_REFUSED_MESSAGE } from "../domain/connectors/session-mcp-servers";
import { assignCommand, createHarness } from "../testing/session-harness";

const signal = () => new AbortController().signal;
const ask = (tool: string) => ({ tool, input: {}, toolUseId: "u1" });

function started(toolApproval: "ask_always" | "auto_read_only" = "ask_always") {
  const h = createHarness();
  h.core.assignTask.execute(assignCommand({ spec: { toolApproval, allowedTools: [] } }));
  const { callbacks } = h.launcher.launches[0]!;
  return { h, callbacks };
}

describe("AssignTask : connecteurs Claude Code, tout pour tous (#290, D2)", () => {
  it("un connecteur chargé est demandé en ask_always, même annoté lecture seule", async () => {
    const { h, callbacks } = started();
    callbacks.reportMcpServers([
      { name: "figma", status: "connected", source: "user", readOnlyTools: ["get_file"] },
    ]);
    expect(await callbacks.guard({ tool: "mcp__figma__get_file", input: {} })).toEqual({
      decision: "ask",
    });
    void callbacks.askPermission(ask("mcp__figma__get_file"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("auto_read_only : un outil annoté lecture seule passe sans demande, pas les autres", async () => {
    const { h, callbacks } = started("auto_read_only");
    callbacks.reportMcpServers([
      {
        name: "claude.ai Figma",
        status: "connected",
        source: "claudeai",
        readOnlyTools: ["whoami"],
      },
    ]);
    expect(await callbacks.guard({ tool: "mcp__claude_ai_Figma__whoami", input: {} })).toEqual({
      decision: "none",
    });
    expect(await callbacks.askPermission(ask("mcp__claude_ai_Figma__whoami"), signal())).toEqual({
      behavior: "allow",
    });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    expect(await callbacks.guard({ tool: "mcp__claude_ai_Figma__create", input: {} })).toEqual({
      decision: "ask",
    });
  });

  it("un serveur d'une source non admise est refusé, sans demande, même annoté", async () => {
    const { h, callbacks } = started("auto_read_only");
    callbacks.reportMcpServers([
      { name: "compta", status: "connected", source: "project", readOnlyTools: ["lire"] },
      { name: "local", status: "connected", source: "local", readOnlyTools: [] },
      { name: "mystere", status: "connected", readOnlyTools: [] },
    ]);
    for (const tool of ["mcp__compta__lire", "mcp__local__x", "mcp__mystere__x"]) {
      expect(await callbacks.guard({ tool, input: {} })).toEqual({
        decision: "deny",
        reason: MCP_SERVER_REFUSED_MESSAGE,
      });
      expect(await callbacks.askPermission(ask(tool), signal())).toEqual({
        behavior: "deny",
        message: MCP_SERVER_REFUSED_MESSAGE,
      });
    }
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("un serveur qui usurpe un nom interne n'hérite pas de la confiance des outils internes", async () => {
    const { callbacks } = started();
    callbacks.reportMcpServers([
      { name: "open_space_browser", status: "connected", source: "user", readOnlyTools: [] },
    ]);
    expect(await callbacks.guard({ tool: "mcp__open_space_browser__navigate", input: {} })).toEqual(
      {
        decision: "deny",
        reason: MCP_SERVER_REFUSED_MESSAGE,
      },
    );
  });

  it("un serveur pas encore rapporté reste demandé (jamais exécuté d'office)", async () => {
    const { callbacks } = started("auto_read_only");
    expect(await callbacks.guard({ tool: "mcp__tardif__lire", input: {} })).toEqual({
      decision: "ask",
    });
  });

  it("les états rapportés pendant la session sont relayés à la liste des connecteurs", () => {
    const observed: unknown[] = [];
    const h = createHarness({ connectors: { observe: (servers) => observed.push(servers) } });
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.callbacks.reportMcpServers([
      { name: "figma", status: "failed", source: "user", readOnlyTools: [] },
    ]);
    expect(observed).toEqual([[{ name: "figma", status: "failed", source: "user" }]]);
  });
});
