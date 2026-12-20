import { describe, expect, it } from "vitest";
import { createToolHarness, PLUGINS_ROOT, pluginRef } from "../testing/tool-harness";

function setup() {
  const h = createToolHarness();
  return { h, inspector: h.core.inspector };
}

describe("ToolInspector", () => {
  it("référence invalide : invalid, sans jamais résoudre ni hacher", () => {
    const { inspector } = setup();
    const result = inspector.inspect(pluginRef({ path: "../evasion" }));
    expect(result).toMatchObject({
      outcome: "unusable",
      report: { toolId: "mon-plugin", status: "invalid" },
    });
  });

  it("navigateur sans exécutable utilisable : unlinked avec un message, rien n'est lancé", () => {
    const { h, inspector } = setup();
    const result = inspector.inspect({ kind: "browser", id: "browser", name: "N" });
    expect(result).toMatchObject({
      outcome: "browser",
      report: { toolId: "browser", status: "unlinked" },
    });
    expect(result.report.message).toMatch(/Chromium/);
    expect(h.installer.calls).toBe(0);
  });

  it("navigateur avec un exécutable utilisable : linked, chemin à lancer", () => {
    const { h, inspector } = setup();
    h.locator.executable = "/usr/bin/google-chrome";
    expect(inspector.inspect({ kind: "browser", id: "browser", name: "N" })).toEqual({
      outcome: "browser",
      tool: { kind: "browser", id: "browser", name: "N" },
      executable: "/usr/bin/google-chrome",
      report: { toolId: "browser", status: "linked" },
    });
  });

  it("linked pour l'empreinte exacte, changed si le plugin pointe ailleurs", () => {
    const { h, inspector } = setup();
    h.fs.addDir(`${PLUGINS_ROOT}/acme/outils`).addDir(`${PLUGINS_ROOT}/acme/autre`);
    const first = inspector.inspect(pluginRef());
    if (first.outcome !== "ready") throw new Error("attendu : ready");
    expect(first.fingerprint).toMatch(/^[0-9a-f]{32}$/);
    h.registry.approve("mon-plugin", first.fingerprint);
    expect(inspector.inspect(pluginRef()).report.status).toBe("linked");
    expect(inspector.inspect(pluginRef({ path: "acme/autre" })).report.status).toBe("changed");
  });

  it("l'autorisation d'un identifiant ne vaut pas pour un autre", () => {
    const { h, inspector } = setup();
    h.fs.addDir(`${PLUGINS_ROOT}/acme/outils`);
    const first = inspector.inspect(pluginRef());
    if (first.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("mon-plugin", first.fingerprint);
    expect(inspector.inspect(pluginRef({ id: "autre" })).report.status).toBe("unlinked");
  });

  describe("plugins confinés", () => {
    it("chemin réel dans le dossier des plugins : empreinte sur le chemin réel", () => {
      const { h, inspector } = setup();
      h.fs.addDir(`${PLUGINS_ROOT}/acme/outils`);
      expect(inspector.inspect(pluginRef())).toMatchObject({
        outcome: "ready",
        resolved: { kind: "plugin", realPath: `${PLUGINS_ROOT}/acme/outils` },
        report: { status: "unlinked" },
      });
    });

    it("plugin introuvable : unreachable", () => {
      const { inspector } = setup();
      expect(inspector.inspect(pluginRef())).toMatchObject({
        outcome: "unusable",
        report: { status: "unreachable" },
      });
    });

    it("lien symbolique vers l'extérieur : invalid", () => {
      const { h, inspector } = setup();
      h.fs.addDir("/ailleurs/plugin").addLink(`${PLUGINS_ROOT}/lien`, "/ailleurs/plugin");
      expect(inspector.inspect(pluginRef({ path: "lien" }))).toMatchObject({
        outcome: "unusable",
        report: { status: "invalid" },
      });
    });

    it("lien symbolique vers l'intérieur : accepté, empreinte sur la cible réelle", () => {
      const { h, inspector } = setup();
      h.fs.addDir(`${PLUGINS_ROOT}/vrai`).addLink(`${PLUGINS_ROOT}/alias`, `${PLUGINS_ROOT}/vrai`);
      expect(inspector.inspect(pluginRef({ path: "alias" }))).toMatchObject({
        outcome: "ready",
        resolved: { realPath: `${PLUGINS_ROOT}/vrai` },
      });
    });

    it("le dossier des plugins lui-même, un fichier ou « .. » sont refusés", () => {
      const { h, inspector } = setup();
      h.fs.addFile(`${PLUGINS_ROOT}/fichier.txt`);
      expect(inspector.inspect(pluginRef({ path: "fichier.txt" })).report.status).toBe("invalid");
      expect(inspector.inspect(pluginRef({ path: "." })).report.status).toBe("invalid");
      expect(inspector.inspect(pluginRef({ path: "../x" })).report.status).toBe("invalid");
    });
  });
});
