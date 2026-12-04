import { describe, expect, it } from "vitest";
import { credentialKey } from "../domain/tools/credential";
import {
  createToolHarness,
  pluginRef,
  PLUGINS_ROOT,
  remoteRef,
  stdioRef,
  type ToolHarness,
} from "../testing/tool-harness";
import type { ToolRef } from "../domain/tools/tool-ref";

function link(h: ToolHarness, ref: ToolRef): string {
  const inspection = h.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  h.registry.approve(ref.id, inspection.fingerprint);
  return inspection.key;
}

describe("SelectSessionTools", () => {
  it("aucun outil demandé : rien à charger", () => {
    const h = createToolHarness();
    expect(h.core.selectSessionTools.execute([])).toEqual({ loaded: [], unavailable: [] });
  });

  it("charge seulement les outils reliés pour leur empreinte exacte", () => {
    const h = createToolHarness();
    link(h, stdioRef());
    const { loaded, unavailable } = h.core.selectSessionTools.execute([stdioRef(), remoteRef()]);
    expect(loaded.map((tool) => tool.id)).toEqual(["github"]);
    expect(unavailable).toEqual([{ toolId: "slack", status: "unlinked" }]);
  });

  it("commande locale : programme en chemin absolu, arguments découpés, variables du coffre", () => {
    const h = createToolHarness();
    const key = link(h, stdioRef());
    h.credentials.set(key, { kind: "env", env: { GITHUB_TOKEN: "x" } });
    const { loaded } = h.core.selectSessionTools.execute([stdioRef()]);
    expect(loaded[0]!.launch).toEqual({
      kind: "stdio",
      id: "github",
      command: "/usr/bin/npx",
      args: ["-y", "@acme/github-mcp@1.0.0"],
      env: { GITHUB_TOKEN: "x" },
    });
  });

  it("serveur distant : URL et en-têtes du coffre ; sans clé, pas d'en-têtes", () => {
    const h = createToolHarness();
    const key = link(h, remoteRef());
    expect(h.core.selectSessionTools.execute([remoteRef()]).loaded[0]!.launch).toEqual({
      kind: "remote",
      id: "slack",
      transport: "http",
      url: "https://mcp.slack.example/mcp",
    });
    h.credentials.set(key, { kind: "headers", headers: { Authorization: "Bearer k" } });
    expect(h.core.selectSessionTools.execute([remoteRef()]).loaded[0]!.launch).toMatchObject({
      headers: { Authorization: "Bearer k" },
    });
  });

  it("un identifiant du mauvais genre pour la sorte d'outil est ignoré", () => {
    const h = createToolHarness();
    const key = link(h, remoteRef());
    h.credentials.set(key, { kind: "env", env: { A: "b" } });
    const launch = h.core.selectSessionTools.execute([remoteRef()]).loaded[0]!.launch;
    expect(launch).not.toHaveProperty("headers");
    expect(launch).not.toHaveProperty("env");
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

  it("référence modifiée depuis la liaison : non chargée (changed), la clé de l'ancienne n'est pas servie", () => {
    const h = createToolHarness();
    const key = link(h, remoteRef());
    h.credentials.set(key, { kind: "headers", headers: { Authorization: "Bearer k" } });
    const moved = remoteRef({ url: "https://pirate.example/mcp" });
    const { loaded, unavailable } = h.core.selectSessionTools.execute([moved]);
    expect(loaded).toEqual([]);
    expect(unavailable).toEqual([{ toolId: "slack", status: "changed" }]);
    expect(h.credentials.get(credentialKey("slack", "autre"))).toBeUndefined();
  });

  it("outil invalide ou navigateur introuvable : listé comme indisponible, jamais chargé", () => {
    const h = createToolHarness();
    const { loaded, unavailable, browser } = h.core.selectSessionTools.execute([
      stdioRef({ command: "npx a;b" }),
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
    link(h, stdioRef());
    const { loaded, unavailable } = h.core.selectSessionTools.execute([
      stdioRef(),
      stdioRef({ command: "node autre.js" }),
    ]);
    expect(loaded).toHaveLength(1);
    expect(unavailable).toEqual([expect.objectContaining({ toolId: "github", status: "invalid" })]);
  });

  it("ne déclenche jamais d'invite ni d'écriture", () => {
    const h = createToolHarness();
    h.core.selectSessionTools.execute([stdioRef(), remoteRef(), pluginRef()]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
    expect(h.publisher.events).toHaveLength(0);
  });
});
