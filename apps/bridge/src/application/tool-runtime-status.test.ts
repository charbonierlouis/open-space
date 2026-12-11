import { describe, expect, it, vi } from "vitest";
import type { LoadedTool } from "./select-session-tools";
import { createToolHarness, remoteRef, type ToolHarness } from "../testing/tool-harness";

function loadedSlack(h: ToolHarness): LoadedTool {
  const inspection = h.core.inspector.inspect(remoteRef());
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  h.registry.approve("slack", inspection.fingerprint);
  return h.core.selectSessionTools.execute([remoteRef()]).loaded[0]!;
}

const reports = (h: ToolHarness) => h.publisher.ofKind("ToolStatusChanged").map((e) => e.report);

describe("ToolRuntimeStatus — statuts du moteur après démarrage", () => {
  it("failed → unreachable", () => {
    const h = createToolHarness();
    h.core.runtimeStatus.apply(
      [loadedSlack(h)],
      [{ name: "slack", status: "failed", readOnlyTools: [] }],
    );
    expect(reports(h)).toEqual([
      expect.objectContaining({ toolId: "slack", status: "unreachable" }),
    ]);
  });

  it("needs-auth → expired si une clé est enregistrée, sinon unlinked", () => {
    const h = createToolHarness();
    const slack = loadedSlack(h);
    h.core.runtimeStatus.apply(
      [slack],
      [{ name: "slack", status: "needs-auth", readOnlyTools: [] }],
    );
    h.credentials.set(slack.key, { kind: "headers", headers: { Authorization: "Bearer k" } });
    h.core.runtimeStatus.apply(
      [slack],
      [{ name: "slack", status: "needs-auth", readOnlyTools: [] }],
    );
    expect(reports(h).map((r) => r.status)).toEqual(["unlinked", "expired"]);
  });

  it("connected : rien à signaler, sauf pour annoncer un retour à la normale", () => {
    const h = createToolHarness();
    const slack = loadedSlack(h);
    h.core.runtimeStatus.apply(
      [slack],
      [{ name: "slack", status: "connected", readOnlyTools: [] }],
    );
    expect(reports(h)).toEqual([]);
    h.core.runtimeStatus.apply([slack], [{ name: "slack", status: "failed", readOnlyTools: [] }]);
    h.core.runtimeStatus.apply(
      [slack],
      [{ name: "slack", status: "connected", readOnlyTools: [] }],
    );
    expect(reports(h).map((r) => r.status)).toEqual(["unreachable", "linked"]);
  });

  it("ignore les serveurs qui ne sont pas des outils reliés de cette session (verdict, plugins)", () => {
    const h = createToolHarness();
    const readOnly = h.core.runtimeStatus.apply(
      [loadedSlack(h)],
      [
        { name: "open_space", status: "failed", readOnlyTools: ["submit_verdict"] },
        { name: "inconnu", status: "connected", readOnlyTools: ["lire"] },
      ],
    );
    expect(reports(h)).toEqual([]);
    expect(readOnly).toEqual([]);
  });

  it("renvoie les noms complets des outils annotés lecture seule des serveurs reliés", () => {
    const h = createToolHarness();
    const readOnly = h.core.runtimeStatus.apply(
      [loadedSlack(h)],
      [{ name: "slack", status: "connected", readOnlyTools: ["search", "history"] }],
    );
    expect(readOnly).toEqual(["mcp__slack__search", "mcp__slack__history"]);
  });

  it("le dernier état de panne est repris par tools.check", () => {
    const h = createToolHarness();
    h.core.runtimeStatus.apply(
      [loadedSlack(h)],
      [{ name: "slack", status: "failed", readOnlyTools: [] }],
    );
    expect(h.core.checkTools.execute([remoteRef()])[0]!.status).toBe("unreachable");
  });

  it("un message ne contient jamais le texte du serveur ni de secret", () => {
    const h = createToolHarness();
    h.core.runtimeStatus.apply(
      [loadedSlack(h)],
      [{ name: "slack", status: "failed", readOnlyTools: [] }],
    );
    expect(reports(h)[0]!.message ?? "").not.toMatch(/https?:/);
  });
});

describe("ToolRuntimeStatus : connexion OAuth (#191)", () => {
  const oauth = {
    kind: "oauth",
    accessToken: "AT-OLD",
    refreshToken: "RT-OLD",
    resource: "https://mcp.slack.example/mcp",
    authorizationServer: {
      issuer: "https://auth.slack.example",
      tokenEndpoint: "https://auth.slack.example/token",
    },
    client: { clientId: "client-1" },
  } as const;

  it("needs-auth sans identifiant : le message ne parle plus d'un OAuth non géré", () => {
    const h = createToolHarness();
    h.core.runtimeStatus.apply(
      [loadedSlack(h)],
      [{ name: "slack", status: "needs-auth", readOnlyTools: [] }],
    );
    const report = reports(h)[0]!;
    expect(report.status).toBe("unlinked");
    expect(report.message).not.toMatch(/ne gère pas/);
    expect(report.message).toMatch(/relie/i);
  });

  it("needs-auth avec un identifiant oauth : un renouvellement est tenté, sans panne s'il réussit", async () => {
    const h = createToolHarness();
    const slack = loadedSlack(h);
    h.credentials.set(slack.key, oauth);
    h.core.runtimeStatus.apply(
      [slack],
      [{ name: "slack", status: "needs-auth", readOnlyTools: [] }],
    );
    await vi.waitFor(() => expect(h.oauth.tokens.refreshes).toHaveLength(1));
    await vi.waitFor(() =>
      expect(h.credentials.get(slack.key)).toMatchObject({ accessToken: "AT-2" }),
    );
    expect(reports(h)).toEqual([]);
    expect(h.core.health.get(slack.key)).toBeUndefined();
  });

  it("needs-auth avec un identifiant oauth : renouvellement impossible, expired", async () => {
    const h = createToolHarness();
    const slack = loadedSlack(h);
    h.credentials.set(slack.key, oauth);
    h.oauth.tokens.refreshResult = { ok: false, reason: "rejected" };
    h.core.runtimeStatus.apply(
      [slack],
      [{ name: "slack", status: "needs-auth", readOnlyTools: [] }],
    );
    await vi.waitFor(() => expect(reports(h)).toHaveLength(1));
    expect(reports(h)[0]).toEqual({
      toolId: "slack",
      status: "expired",
      message: "reconnectez ce connecteur",
    });
    expect(h.core.health.get(slack.key)).toBe("expired");
  });
});
