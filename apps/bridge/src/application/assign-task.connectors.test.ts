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

  it("serveur jamais vu, sans provenance (canUseTool) : refusé, fermé par défaut", async () => {
    const { h, callbacks } = started("auto_read_only");
    expect(await callbacks.guard({ tool: "mcp__tardif__lire", input: {} })).toEqual({
      decision: "deny",
      reason: MCP_SERVER_REFUSED_MESSAGE,
    });
    expect(await callbacks.askPermission(ask("mcp__tardif__lire"), signal())).toEqual({
      behavior: "deny",
      message: MCP_SERVER_REFUSED_MESSAGE,
    });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("appel avant le premier rapport : la source du crochet décide (project refusé, user demandé)", async () => {
    const { callbacks } = started("auto_read_only");
    expect(
      await callbacks.guard({
        tool: "mcp__compta__lire",
        input: {},
        mcpServer: { name: "compta", source: "project" },
      }),
    ).toEqual({ decision: "deny", reason: MCP_SERVER_REFUSED_MESSAGE });
    expect(
      await callbacks.guard({
        tool: "mcp__figma__get",
        input: {},
        mcpServer: { name: "figma", source: "user" },
      }),
    ).toEqual({ decision: "ask" });
  });

  it("la provenance du crochet suit l'appel jusqu'à la demande (canUseTool)", async () => {
    const { h, callbacks } = started();
    const pending = callbacks.askPermission(
      { ...ask("mcp__figma__get"), mcpServer: { name: "figma", source: "user" } },
      signal(),
    );
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.respondToPermission.execute("req-1", false);
    expect(await pending).toMatchObject({ behavior: "deny" });
  });

  it("collision `a` / `a__b` : la lecture seule suit le serveur du crochet", async () => {
    const { callbacks } = started("auto_read_only");
    callbacks.reportMcpServers([
      { name: "a", status: "connected", source: "user", readOnlyTools: ["b__c"] },
      { name: "a__b", status: "connected", source: "user", readOnlyTools: [] },
    ]);
    expect(
      await callbacks.guard({
        tool: "mcp__a__b__c",
        input: {},
        mcpServer: { name: "a", source: "user" },
      }),
    ).toEqual({ decision: "none" });
    expect(
      await callbacks.guard({
        tool: "mcp__a__b__c",
        input: {},
        mcpServer: { name: "a__b", source: "user" },
      }),
    ).toEqual({ decision: "ask" });
  });

  it("serveur arrivé en retard : demandé avant son rapport, sans demande une fois annoté lecture seule", async () => {
    const { callbacks } = started("auto_read_only");
    const call = {
      tool: "mcp__figma__get",
      input: {},
      mcpServer: { name: "figma", source: "user" },
    };
    expect(await callbacks.guard(call)).toEqual({ decision: "ask" });
    callbacks.reportMcpServers([
      { name: "figma", status: "connected", source: "user", readOnlyTools: ["get"] },
    ]);
    expect(await callbacks.guard(call)).toEqual({ decision: "none" });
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
