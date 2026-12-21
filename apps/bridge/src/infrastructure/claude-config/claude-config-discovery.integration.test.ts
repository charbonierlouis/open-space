import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDiscoveryCore } from "../../application/discovery-core";
import { FakeDiscoveryEntryIds } from "../../testing/fake-claude-config-reader";
import { FakeLogger } from "../../testing/fake-logger";
import { NodeWorkspaceFileSystem } from "../fs/node-workspace-file-system";
import { locateClaudeConfig } from "./claude-config-locations";
import { FileClaudeConfigReader } from "./file-claude-config-reader";

// Fixtures de bout en bout : vrais fichiers dans un faux dossier personnel, vrai lecteur, vrai
// système de fichiers, cas d'usage réel. Aucun chemin de l'ordinateur ne doit apparaître dans la
// réponse sérialisée ni dans les journaux.

const FIXTURES = fileURLToPath(new URL("./fixtures/", import.meta.url));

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
  const pluginsRoot = path.join(home, ".open-space", "plugins");
  mkdirSync(pluginsRoot, { recursive: true });
  const reader = new FileClaudeConfigReader({
    fs,
    locations: locateClaudeConfig({ home, env: {}, platform: "linux" }),
    logger,
  });
  const core = createDiscoveryCore({
    reader,
    fs,
    ids: new FakeDiscoveryEntryIds(),
    logger,
    pluginsRoot,
  });
  return { core, logger, pluginsRoot };
}

describe("découverte des plugins de bout en bout", () => {
  it("aucun chemin de l'ordinateur dans la réponse sérialisée ni dans les journaux", async () => {
    const { core, logger } = setup();
    put(
      path.join(home, ".claude/plugins/installed_plugins.json"),
      "installed-plugins.v2.json",
      (text) => text.replaceAll("/home/alice", home),
    );
    const outcome = await core.discover.execute("c1");
    const everything = JSON.stringify([outcome, logger.infos, logger.errors, logger.causes]);
    expect(everything).not.toContain(home);
    expect(everything).not.toContain("alice");
    expect(outcome.sources).toEqual([{ source: "claude_code_plugins", state: "ok" }]);
  });

  it("plugins dans le dossier des plugins du bridge : importables ; ailleurs : refusés", async () => {
    const { core, pluginsRoot } = setup();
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
    expect(
      entries.map((e) => [e.plugin, e.importable && e.tool.kind === "plugin" && e.tool.path]),
    ).toEqual([
      ["acme-tools@acme-market", "cache/acme-market/acme-tools/1.2.0"],
      ["inline-tools@acme-market", false],
      ["bad record@acme-market", false],
    ]);
  });
});
