import { describe, expect, it } from "vitest";
import {
  createToolHarness,
  PLUGINS_ROOT,
  pluginRef,
  type ToolHarness,
} from "../testing/tool-harness";

/** Plugin présent dans le dossier des plugins des tests. */
function plugin(h: ToolHarness, id: string) {
  h.fs.addDir(`${PLUGINS_ROOT}/${id}`);
  return pluginRef({ id, name: id, path: id });
}

describe("CheckTools : état sans effet de bord", () => {
  it("un état par référence, dans l'ordre reçu", () => {
    const h = createToolHarness();
    const linked = plugin(h, "relie");
    const inspection = h.core.inspector.inspect(linked);
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("relie", inspection.fingerprint);

    const reports = h.core.checkTools.execute([
      plugin(h, "libre"),
      linked,
      pluginRef({ id: "x", path: "../evasion" }),
      pluginRef({ id: "absent", path: "absent" }),
    ]);
    expect(reports.map((r) => `${r.toolId}:${r.status}`)).toEqual([
      "libre:unlinked",
      "relie:linked",
      "x:invalid",
      "absent:unreachable",
    ]);
  });

  it("changed quand l'empreinte diffère de l'autorisation du même identifiant", () => {
    const h = createToolHarness();
    const ref = plugin(h, "relie");
    h.registry.approve("relie", "ancienne-empreinte");
    expect(h.core.checkTools.execute([ref])[0]!.status).toBe("changed");
  });

  it("n'a aucun effet de bord : ni invite, ni événement, ni écriture", () => {
    const h = createToolHarness();
    h.core.checkTools.execute([plugin(h, "a"), plugin(h, "b")]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.publisher.events).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
  });

  it("signale une demande en cours d'approbation locale", () => {
    const h = createToolHarness();
    const ref = plugin(h, "a");
    h.core.linkTool.execute(ref, "https://app.example");
    expect(h.core.checkTools.execute([ref])[0]).toMatchObject({
      status: "awaiting_local_approval",
    });
  });

  it("reprend le dernier état de panne connu d'un outil relié (unreachable)", () => {
    const h = createToolHarness();
    const ref = plugin(h, "a");
    const inspection = h.core.inspector.inspect(ref);
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("a", inspection.fingerprint);
    h.core.health.set(inspection.key, "unreachable");
    expect(h.core.checkTools.execute([ref])[0]).toMatchObject({ status: "unreachable" });
  });
});

describe("CheckTools : navigateur", () => {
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
