import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeBrowserInstaller, FakeBrowserLocator } from "../../testing/fake-browser-ports";
import { createToolCore, type ToolCore } from "../../application/tool-core";
import type { ToolRef } from "../../domain/tools/tool-ref";
import { FakeLocalConsent } from "../../testing/fake-tool-ports";
import { FakeLogger } from "../../testing/fake-logger";
import { RecordingEventPublisher } from "../../testing/recording-event-publisher";
import { NodeWorkspaceFileSystem } from "../fs/node-workspace-file-system";
import { NodeHasher } from "../system/node-hasher";
import { FileToolApprovalRegistry } from "./file-tool-approval-registry";

/**
 * Essai réel de la liaison d'un plugin (#290 : les connecteurs viennent de Claude Code) : vrais
 * adapters (SHA-256, fichier des autorisations, système de fichiers), faux consentement local.
 */

let root: string;
let core: ToolCore;
let consent: FakeLocalConsent;
let publisher: RecordingEventPublisher;
let pluginsRoot: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-link-")));
  pluginsRoot = path.join(root, "plugins");
  mkdirSync(path.join(pluginsRoot, "acme", "outils"), { recursive: true });
  mkdirSync(path.join(pluginsRoot, "acme", "autre"), { recursive: true });
  consent = new FakeLocalConsent();
  publisher = new RecordingEventPublisher();
  core = createToolCore({
    fs: new NodeWorkspaceFileSystem(),
    hasher: new NodeHasher(),
    registry: new FileToolApprovalRegistry(path.join(root, "data", "approvals.json")),
    consent,
    locator: new FakeBrowserLocator(null),
    installer: new FakeBrowserInstaller(new FakeBrowserLocator(null)),
    publisher,
    logger: new FakeLogger(),
    pluginsRoot,
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const plugin = (over: Partial<Extract<ToolRef, { kind: "plugin" }>> = {}): ToolRef => ({
  kind: "plugin",
  id: "acme",
  name: "Acme",
  path: "acme/outils",
  ...over,
});

describe("liaison d'un plugin (essai réel)", () => {
  it("non relié : jamais chargé ; relié après accord local : chargé avec son chemin réel", async () => {
    expect(core.selectSessionTools.execute([plugin()]).loaded).toEqual([]);

    core.linkTool.execute(plugin(), "http://localhost:3000");
    expect(consent.asked[0]!.lines.join("\n")).toContain(path.join(pluginsRoot, "acme", "outils"));
    consent.answer({ approved: true });
    await vi.waitFor(() =>
      expect(publisher.ofKind("ToolStatusChanged").at(-1)!.report.status).toBe("linked"),
    );

    expect(readFileSync(path.join(root, "data", "approvals.json"), "utf8")).toContain("acme");
    const selection = core.selectSessionTools.execute([plugin()]);
    expect(selection.loaded.map((tool) => tool.launch)).toEqual([
      { kind: "plugin", id: "acme", path: path.join(pluginsRoot, "acme", "outils") },
    ]);
  });

  it("changer le chemin invalide l'autorisation (changed)", async () => {
    core.linkTool.execute(plugin(), "http://localhost:3000");
    consent.answer({ approved: true });
    await vi.waitFor(() =>
      expect(core.selectSessionTools.execute([plugin()]).loaded).toHaveLength(1),
    );

    const selection = core.selectSessionTools.execute([plugin({ path: "acme/autre" })]);
    expect(selection.loaded).toEqual([]);
    expect(selection.unavailable).toEqual([{ toolId: "acme", status: "changed" }]);
  });

  it("plugin : un lien symbolique qui sort du dossier des plugins est refusé", () => {
    const dehors = path.join(root, "dehors");
    mkdirSync(dehors);
    symlinkSync(dehors, path.join(pluginsRoot, "lien"));
    const report = core.checkTools.execute([
      { kind: "plugin", id: "evil", name: "E", path: "lien" },
      { kind: "plugin", id: "ok", name: "O", path: "acme/outils" },
      { kind: "plugin", id: "remonte", name: "R", path: "acme/../../dehors" },
    ]);
    expect(report.map((r) => `${r.toolId}:${r.status}`)).toEqual([
      "evil:invalid",
      "ok:unlinked",
      "remonte:invalid",
    ]);
  });
});
