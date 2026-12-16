import { CONNECTOR_NEVER_MESSAGE, type ConnectorLevels } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { ToolRef } from "../domain/tools/tool-ref";
import { assignCommand, createHarness } from "../testing/session-harness";
import { remoteRef } from "../testing/tool-harness";

const signal = () => new AbortController().signal;

function started(opts: {
  toolApproval?: "ask_always" | "auto_read_only";
  connectorLevels?: ConnectorLevels;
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
        toolApproval: opts.toolApproval ?? "ask_always",
        allowedTools: [],
        ...(opts.connectorLevels ? { connectorLevels: opts.connectorLevels } : {}),
      },
    }),
  );
  const { callbacks } = h.launcher.launches[0]!;
  callbacks.reportMcpServers([{ name: "slack", status: "connected", readOnlyTools: ["search"] }]);
  return { h, callbacks };
}

const ask = (tool: string) => ({ tool, input: {}, toolUseId: "u1" });

describe("AssignTask : niveaux par connecteur (#207)", () => {
  it("ToolSearch et consorts : jamais de demande, en ask_always comme sans niveaux", async () => {
    for (const levels of [undefined, { slack: "ask" as const }]) {
      const { h, callbacks } = started({ connectorLevels: levels });
      for (const tool of ["ToolSearch", "TodoWrite", "ListMcpResourcesTool"]) {
        expect(await callbacks.guard({ tool, input: {} })).toEqual({ decision: "none" });
        expect(await callbacks.askPermission(ask(tool), signal())).toEqual({ behavior: "allow" });
      }
      expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    }
  });

  it("Skill reste demandé, jamais exécuté sans demande", async () => {
    const { h, callbacks } = started({ connectorLevels: { slack: "auto" } });
    expect(await callbacks.guard({ tool: "Skill", input: {} })).toEqual({ decision: "ask" });
    void callbacks.askPermission(ask("Skill"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("Web = Demander (ask_always) + connecteur auto : outil non annoté sans demande", async () => {
    const { h, callbacks } = started({ connectorLevels: { slack: "auto" } });
    expect(await callbacks.guard({ tool: "mcp__slack__post", input: {} })).toEqual({
      decision: "none",
    });
    expect(await callbacks.askPermission(ask("mcp__slack__post"), signal())).toEqual({
      behavior: "allow",
    });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("connecteur never : refus sans demande, avec la raison pour l'agent", async () => {
    const { h, callbacks } = started({ connectorLevels: { slack: "never" } });
    expect(await callbacks.guard({ tool: "mcp__slack__search", input: {} })).toEqual({
      decision: "deny",
      reason: CONNECTOR_NEVER_MESSAGE,
    });
    expect(await callbacks.askPermission(ask("mcp__slack__search"), signal())).toEqual({
      behavior: "deny",
      message: CONNECTOR_NEVER_MESSAGE,
    });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("connecteur ask : demandé même annoté lecture seule", async () => {
    const { h, callbacks } = started({
      toolApproval: "auto_read_only",
      connectorLevels: { slack: "ask" },
    });
    expect(await callbacks.guard({ tool: "mcp__slack__search", input: {} })).toEqual({
      decision: "ask",
    });
    void callbacks.askPermission(ask("mcp__slack__search"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("champ présent, connecteur sans réglage : annoté auto même en ask_always, le reste demandé", async () => {
    const { h, callbacks } = started({ connectorLevels: {} });
    expect(await callbacks.guard({ tool: "mcp__slack__search", input: {} })).toEqual({
      decision: "none",
    });
    expect(await callbacks.askPermission(ask("mcp__slack__search"), signal())).toEqual({
      behavior: "allow",
    });
    expect(await callbacks.guard({ tool: "mcp__slack__post", input: {} })).toEqual({
      decision: "ask",
    });
    void callbacks.askPermission(ask("mcp__slack__post"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("champ absent : ancienne règle (annoté auto seulement en auto_read_only)", async () => {
    const asked = started({ toolApproval: "ask_always" });
    void asked.callbacks.askPermission(ask("mcp__slack__search"), signal());
    await vi.waitFor(() => expect(asked.h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    const auto = started({ toolApproval: "auto_read_only" });
    expect(await auto.callbacks.askPermission(ask("mcp__slack__search"), signal())).toEqual({
      behavior: "allow",
    });
  });

  it("un serveur interne ou non relié n'est jamais auto-approuvé par un niveau", async () => {
    const { h, callbacks } = started({ connectorLevels: { open_space: "auto", pirate: "auto" } });
    expect(await callbacks.guard({ tool: "mcp__pirate__x", input: {} })).toEqual({
      decision: "ask",
    });
    void callbacks.askPermission(ask("mcp__pirate__x"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });
});
