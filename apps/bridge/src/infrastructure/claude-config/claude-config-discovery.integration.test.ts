import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDiscoveryCore } from "../../application/discovery-core";
import { ListProjects } from "../../application/list-projects";
import { FakeClock } from "../../testing/fake-clock";
import { FakeDiscoveryEntryIds } from "../../testing/fake-claude-config-reader";
import { FakeLogger } from "../../testing/fake-logger";
import { createToolHarness } from "../../testing/tool-harness";
import { NodeWorkspaceFileSystem } from "../fs/node-workspace-file-system";
import { locateClaudeConfig } from "./claude-config-locations";
import { FileClaudeConfigReader } from "./file-claude-config-reader";

// Fixtures PIÉGÉES de bout en bout : vrais fichiers dans un faux dossier personnel, vrai lecteur, vrai
// système de fichiers, cas d'usage réel. Aucune valeur secrète ne doit apparaître dans la réponse
// sérialisée ni dans les journaux, aucun chemin de l'ordinateur non plus.

const FIXTURES = new URL("./fixtures/", import.meta.url).pathname;

let home: string;
beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "open-space-discovery-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function put(target: string, fixture: string, rewrite?: (text: string) => string) {
  mkdirSync(path.dirname(target), { recursive: true });
  if (rewrite === undefined) cpSync(path.join(FIXTURES, fixture), target);
  else writeFileSync(target, rewrite(readFileSync(path.join(FIXTURES, fixture), "utf8")));
}

function setup() {
  const logger = new FakeLogger();
  const fs = new NodeWorkspaceFileSystem();
  const workspace = path.join(home, "ws");
  const pluginsRoot = path.join(home, ".open-space", "plugins");
  mkdirSync(path.join(workspace, "shop"), { recursive: true });
  mkdirSync(pluginsRoot, { recursive: true });
  const reader = new FileClaudeConfigReader({
    fs,
    locations: locateClaudeConfig({ home, env: {}, platform: "linux" }),
    logger,
  });
  const tools = createToolHarness();
  const core = createDiscoveryCore({
    reader,
    projects: new ListProjects(fs, workspace, logger),
    fs,
    ids: new FakeDiscoveryEntryIds(),
    clock: new FakeClock(0),
    logger,
    pluginsRoot,
    inspector: tools.core.inspector,
    credentials: tools.credentials,
    approvals: tools.registry,
  });
  return { core, logger, workspace, pluginsRoot };
}

describe("découverte de bout en bout sur les fixtures piégées", () => {
  it("aucune valeur secrète ni chemin de l'ordinateur dans la réponse sérialisée ni dans les journaux", async () => {
    const { core, logger, workspace } = setup();
    put(path.join(home, ".claude.json"), "claude-json.trapped.json");
    put(
      path.join(home, ".config/Claude/claude_desktop_config.json"),
      "claude-desktop-config.trapped.json",
    );
    put(path.join(workspace, "shop", ".mcp.json"), "mcp-json.trapped.json");
    put(
      path.join(home, ".claude/plugins/installed_plugins.json"),
      "installed-plugins.v2.json",
      (text) => text.replaceAll("/home/alice", home),
    );
    const outcome = await core.discover.execute("c1");
    const everything = JSON.stringify([outcome, logger.infos, logger.errors, logger.causes]);
    expect(everything).not.toContain("FAUX");
    expect(JSON.stringify(outcome)).not.toContain(home);
    expect(JSON.stringify(outcome)).not.toContain("alice");
    expect(outcome.sources.map((s) => s.state)).toEqual(["ok", "ok", "ok", "ok"]);
  });

  it("motifs de refus et secrets comptés, entrée par entrée", async () => {
    const { core, workspace } = setup();
    put(path.join(home, ".claude.json"), "claude-json.trapped.json");
    put(
      path.join(home, ".config/Claude/claude_desktop_config.json"),
      "claude-desktop-config.trapped.json",
    );
    put(path.join(workspace, "shop", ".mcp.json"), "mcp-json.trapped.json");
    const { entries, truncated } = await core.discover.execute("c1");
    expect(truncated).toBe(false);
    const summary = Object.fromEntries(
      entries.map((e) => [
        e.importable ? e.tool.name : e.name,
        e.importable ? `ok:${e.secretCount}` : `${e.refusal}:${e.secretCount}`,
      ]),
    );
    expect(summary).toEqual({
      "github-env": "ok:1",
      "api-headers": "ok:2",
      "token-in-query": "ok:2",
      "basic-auth-url": "ok:1",
      "token-in-args": "secret_in_args:0",
      "token-in-args-equals": "secret_in_args:0",
      "shell-metachar": "shell_metacharacter:0",
      "env-reference-only": "invalid_url:1",
      "headers-helper": "headers_helper:0",
      "ftp-transport": "unsupported_transport:0",
      "bad-url": "invalid_url:0",
      "project-secret": "ok:1",
      "remote-headers": "secret_in_args:0",
      "remote-query": "secret_in_args:0",
      metachar: "shell_metacharacter:0",
      "url-style": "ok:1",
      "token-neutral-param": "ok:1",
      "token-in-path": "invalid_url:0",
      "env-secret": "ok:2",
      "header-secret": "ok:2",
      "query-secret": "ok:1",
      "userinfo-secret": "ok:1",
      "args-secret": "secret_in_args:0",
      "args-metachar": "shell_metacharacter:0",
    });
    // Le même serveur GitHub, déclaré dans Claude Code et dans Claude Desktop : une seule entrée.
    const github = entries.find((e) => e.importable && e.tool.name === "github-env");
    expect(github?.origins).toEqual([{ source: "claude_code_user" }, { source: "claude_desktop" }]);
    // URL nettoyées.
    const urls = entries.flatMap((e) => (e.importable && "url" in e.tool ? [e.tool.url] : []));
    expect(urls).toContain("https://sse.example.invalid/sse?workspace=acme");
    expect(urls).toContain("https://q.example.invalid/mcp?v=2");
    expect(urls).toContain("https://w.example.invalid/mcp");
  });

  it("sources valides : serveurs, plugins en dehors du dossier des plugins non importables", async () => {
    const { core, workspace, pluginsRoot } = setup();
    put(path.join(home, ".claude.json"), "claude-json.valid.json");
    put(
      path.join(home, ".config/Claude/claude_desktop_config.json"),
      "claude-desktop-config.valid.json",
    );
    put(path.join(workspace, "shop", ".mcp.json"), "mcp-json.valid.json");
    mkdirSync(path.join(pluginsRoot, "cache/acme-market/acme-tools/1.2.0"), { recursive: true });
    mkdirSync(path.join(home, ".claude/plugins/cache/acme-market/inline-tools/0.3.0"), {
      recursive: true,
    });
    put(
      path.join(home, ".claude/plugins/installed_plugins.json"),
      "installed-plugins.v2.json",
      (text) =>
        text
          .replace(
            "/home/alice/.claude/plugins/cache/acme-market/acme-tools/1.2.0",
            path.join(pluginsRoot, "cache/acme-market/acme-tools/1.2.0"),
          )
          .replaceAll("/home/alice", home),
    );
    const { entries } = await core.discover.execute("c1");
    const plugins = entries.filter((e) => e.plugin !== undefined);
    expect(
      plugins.map((e) => [e.plugin, e.importable && e.tool.kind === "plugin" && e.tool.path]),
    ).toEqual([
      ["acme-tools@acme-market", "cache/acme-market/acme-tools/1.2.0"],
      ["inline-tools@acme-market", false],
      ["bad record@acme-market", false],
    ]);
    // `ws` refusé ; `sdk` absent ; `stripe` distant fusionné entre Claude Code (utilisateur) et le
    // `.mcp.json` du projet, alors que celui de Claude Desktop passe par une commande : autre entrée.
    expect(
      entries.find((e) => !e.importable && e.refusal === "unsupported_transport"),
    ).toBeDefined();
    expect(entries.find((e) => e.importable && e.tool.name === "sdk-only")).toBeUndefined();
    const stripe = entries.filter((e) => e.importable && e.tool.name === "stripe");
    expect(stripe.map((e) => e.origins.map((o) => o.source))).toEqual([
      ["claude_code_user", "claude_code_project"],
      ["claude_desktop"],
    ]);
  });
});
