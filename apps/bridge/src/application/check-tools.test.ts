import { describe, expect, it, vi } from "vitest";
import { oauthDiscovery } from "../testing/fake-oauth-ports";
import { createToolHarness, remoteRef, stdioRef } from "../testing/tool-harness";

describe("CheckTools — état sans effet de bord", () => {
  it("un état par référence, dans l'ordre reçu", () => {
    const h = createToolHarness();
    const slack = h.core.inspector.inspect(remoteRef());
    if (slack.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("slack", slack.fingerprint);

    const reports = h.core.checkTools.execute([
      stdioRef(),
      remoteRef(),
      stdioRef({ id: "x", command: "a;b" }),
      remoteRef({ id: "ancien", url: "https://a.example/mcp" }),
    ]);
    expect(reports.map((r) => `${r.toolId}:${r.status}`)).toEqual([
      "github:unlinked",
      "slack:linked",
      "x:invalid",
      "ancien:unlinked",
    ]);
  });

  it("changed quand l'empreinte diffère de l'autorisation du même identifiant", () => {
    const h = createToolHarness();
    h.registry.approve("slack", "ancienne-empreinte");
    expect(h.core.checkTools.execute([remoteRef()])[0]!.status).toBe("changed");
  });

  it("n'a aucun effet de bord : ni invite, ni événement, ni écriture", () => {
    const h = createToolHarness();
    h.core.checkTools.execute([stdioRef(), remoteRef()]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.publisher.events).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
    expect(h.credentials.entries.size).toBe(0);
  });

  it("signale une demande en cours d'approbation locale", () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), "https://app.example");
    expect(h.core.checkTools.execute([stdioRef()])[0]).toMatchObject({
      status: "awaiting_local_approval",
    });
  });

  it("reprend le dernier état de panne connu d'un outil relié (expired, unreachable)", () => {
    const h = createToolHarness();
    const inspection = h.core.inspector.inspect(remoteRef());
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("slack", inspection.fingerprint);
    h.core.health.set(inspection.key, "expired");
    expect(h.core.checkTools.execute([remoteRef()])[0]).toMatchObject({ status: "expired" });
  });
});

describe("CheckTools — navigateur", () => {
  const browserRef = { kind: "browser", id: "browser", name: "Navigateur" } as const;

  it("linked si un navigateur est utilisable, unlinked avec un message sinon", () => {
    const h = createToolHarness();
    expect(h.core.checkTools.execute([browserRef])).toEqual([
      expect.objectContaining({ toolId: "browser", status: "unlinked" }),
    ]);
    h.locator.executable = "/usr/bin/chromium";
    expect(h.core.checkTools.execute([browserRef])).toEqual([
      { toolId: "browser", status: "linked" },
    ]);
  });

  it("ne lance rien : ni installation, ni invite, ni événement", () => {
    const h = createToolHarness();
    h.core.checkTools.execute([browserRef]);
    expect(h.installer.calls).toBe(0);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.publisher.events).toHaveLength(0);
  });
});

describe("CheckTools : connexion OAuth en cours (#191)", () => {
  it("connecting pendant la phase navigateur, awaiting_local_approval avant", async () => {
    const h = createToolHarness();
    h.oauth.discovery.result = oauthDiscovery();
    h.core.linkTool.execute(remoteRef(), "https://app.example");
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    expect(h.core.checkTools.execute([remoteRef()])[0]).toMatchObject({
      status: "awaiting_local_approval",
    });
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(h.oauth.browser.opened).toHaveLength(1));
    expect(h.core.checkTools.execute([remoteRef()])[0]).toMatchObject({ status: "connecting" });
  });
});
