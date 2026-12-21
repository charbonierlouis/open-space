import { describe, expect, it } from "vitest";
import {
  createToolHarness,
  pluginRef,
  PLUGINS_ROOT,
  type ToolHarness,
} from "../testing/tool-harness";
import type { ToolRef } from "../domain/tools/tool-ref";

function link(h: ToolHarness, ref: ToolRef): string {
  const inspection = h.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  h.registry.approve(ref.id, inspection.fingerprint);
  return inspection.key;
}

function plugin(h: ToolHarness, id: string) {
  h.fs.addDir(`${PLUGINS_ROOT}/${id}`);
  return pluginRef({ id, name: id, path: id });
}

describe("SelectSessionTools", () => {
  it("aucun outil demandé : rien à charger", () => {
    const h = createToolHarness();
    expect(h.core.selectSessionTools.execute([])).toEqual({ loaded: [], unavailable: [] });
  });

  it("charge seulement les plugins reliés pour leur empreinte exacte", () => {
    const h = createToolHarness();
    const a = plugin(h, "a");
    const b = plugin(h, "b");
    link(h, a);
    const { loaded, unavailable } = h.core.selectSessionTools.execute([a, b]);
    expect(loaded.map((tool) => tool.id)).toEqual(["a"]);
    expect(unavailable).toEqual([{ toolId: "b", status: "unlinked" }]);
  });

  it("plugin relié : chemin réel", () => {
    const h = createToolHarness();
    h.fs.addDir(`${PLUGINS_ROOT}/acme/outils`);
    link(h, pluginRef());
    expect(h.core.selectSessionTools.execute([pluginRef()]).loaded[0]!.launch).toEqual({
      kind: "plugin",
      id: "mon-plugin",
      path: `${PLUGINS_ROOT}/acme/outils`,
    });
  });

  it("référence modifiée depuis la liaison : non chargée (changed)", () => {
    const h = createToolHarness();
    const a = plugin(h, "a");
    plugin(h, "autre");
    link(h, a);
    const moved = pluginRef({ id: "a", name: "a", path: "autre" });
    const { loaded, unavailable } = h.core.selectSessionTools.execute([moved]);
    expect(loaded).toEqual([]);
    expect(unavailable).toEqual([{ toolId: "a", status: "changed" }]);
  });

  it("outil invalide ou navigateur introuvable : listé comme indisponible, jamais chargé", () => {
    const h = createToolHarness();
    const { loaded, unavailable, browser } = h.core.selectSessionTools.execute([
      pluginRef({ id: "x", path: "../evasion" }),
      { kind: "browser", id: "browser", name: "N" },
    ]);
    expect(loaded).toEqual([]);
    expect(browser).toBeUndefined();
    expect(unavailable.map((r) => r.status)).toEqual(["invalid", "unlinked"]);
  });

  it("navigateur utilisable : sélectionné avec son exécutable, sans être un outil chargé", () => {
    const h = createToolHarness();
    h.locator.executable = "/usr/bin/chromium";
    const { loaded, unavailable, browser } = h.core.selectSessionTools.execute([
      { kind: "browser", id: "browser", name: "N" },
    ]);
    expect(browser).toEqual({ executable: "/usr/bin/chromium" });
    expect(loaded).toEqual([]);
    expect(unavailable).toEqual([]);
  });

  it("aucune empreinte ni accord local pour le navigateur : aucune invite, aucune écriture", () => {
    const h = createToolHarness();
    h.locator.executable = "/usr/bin/chromium";
    h.core.selectSessionTools.execute([{ kind: "browser", id: "browser", name: "N" }]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
  });

  it("identifiant en double : le second est refusé (même nom de serveur MCP)", () => {
    const h = createToolHarness();
    const a = plugin(h, "a");
    plugin(h, "autre");
    link(h, a);
    const { loaded, unavailable } = h.core.selectSessionTools.execute([
      a,
      pluginRef({ id: "a", path: "autre" }),
    ]);
    expect(loaded).toHaveLength(1);
    expect(unavailable).toEqual([expect.objectContaining({ toolId: "a", status: "invalid" })]);
  });

  it("ne déclenche jamais d'invite ni d'écriture", () => {
    const h = createToolHarness();
    h.core.selectSessionTools.execute([plugin(h, "a"), pluginRef()]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
    expect(h.publisher.events).toHaveLength(0);
  });
});
