import { describe, expect, it, vi } from "vitest";
import { FakeConnectorTrustRegistry } from "../testing/fake-connector-trust-registry";
import { assignCommand, createHarness } from "../testing/session-harness";

const signal = () => new AbortController().signal;
const ask = (tool: string) => ({ tool, input: {}, toolUseId: "u1" });

function started() {
  const trust = new FakeConnectorTrustRegistry();
  const h = createHarness({ connectorTrust: trust });
  h.core.assignTask.execute(
    assignCommand({ spec: { toolApproval: "ask_always", allowedTools: [] } }),
  );
  const { callbacks } = h.launcher.launches[0]!;
  return { h, trust, callbacks };
}

const figma = (fingerprint?: string, source = "user") => ({
  name: "figma",
  status: "connected" as const,
  source,
  readOnlyTools: [],
  ...(fingerprint === undefined ? {} : { fingerprint }),
});

describe("AssignTask : connecteur autorisé automatiquement (#296)", () => {
  it("source et empreinte autorisées : tous les outils passent sans demande, écriture comprise", async () => {
    const { h, trust, callbacks } = started();
    trust.trust({ source: "user", name: "figma", fingerprint: "f1" });
    callbacks.reportMcpServers([figma("f1")]);
    expect(await callbacks.guard({ tool: "mcp__figma__create_frame", input: {} })).toEqual({
      decision: "none",
    });
    expect(await callbacks.askPermission(ask("mcp__figma__create_frame"), signal())).toEqual({
      behavior: "allow",
    });
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("autre empreinte ou autre source : la demande de validation reste", async () => {
    const { h, trust, callbacks } = started();
    trust.trust({ source: "user", name: "figma", fingerprint: "f1" });
    callbacks.reportMcpServers([figma("f2")]);
    expect(await callbacks.guard({ tool: "mcp__figma__x", input: {} })).toEqual({
      decision: "ask",
    });
    callbacks.reportMcpServers([figma("f1", "claudeai")]);
    void callbacks.askPermission(ask("mcp__figma__x"), signal());
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("serveur jamais vu : refusé, même si un nom autorisé existe", async () => {
    const { trust, callbacks } = started();
    trust.trust({ source: "user", name: "figma", fingerprint: "f1" });
    const verdict = await callbacks.guard({ tool: "mcp__figma__x", input: {} });
    expect(verdict.decision).toBe("deny");
  });

  it("le retrait de l'autorisation prend effet dès l'appel suivant, tâche en cours", async () => {
    const { trust, callbacks } = started();
    trust.trust({ source: "user", name: "figma", fingerprint: "f1" });
    callbacks.reportMcpServers([figma("f1")]);
    expect(await callbacks.guard({ tool: "mcp__figma__x", input: {} })).toEqual({
      decision: "none",
    });
    trust.forget("user", "figma");
    expect(await callbacks.guard({ tool: "mcp__figma__x", input: {} })).toEqual({
      decision: "ask",
    });
  });

  it("un connecteur géré n'est jamais autorisé d'office", async () => {
    const { callbacks, trust } = started();
    trust.trust({ source: "user", name: "figma", fingerprint: "f1" });
    callbacks.reportMcpServers([figma("f1", "managed")]);
    expect(await callbacks.guard({ tool: "mcp__figma__x", input: {} })).toEqual({
      decision: "ask",
    });
  });
});
