import { createToolCore, type ToolCore } from "../application/tool-core";
import type { SessionToolsPort } from "../application/tool-core";
import type { ToolRef } from "../domain/tools/tool-ref";
import { FakeLogger } from "./fake-logger";
import { FakeBrowserInstaller, FakeBrowserLocator } from "./fake-browser-ports";
import {
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "./fake-tool-ports";
import { InMemoryWorkspaceFileSystem } from "./in-memory-workspace-file-system";
import { RecordingEventPublisher } from "./recording-event-publisher";

/** Dossier des plugins des tests. */
export const PLUGINS_ROOT = "/home/u/.open-space/plugins";

/** Cas d'usage des outils câblés sur des doubles en mémoire de tous les ports. */
export interface ToolHarness {
  core: ToolCore;
  fs: InMemoryWorkspaceFileSystem;
  hasher: FakeHasher;
  resolver: FakeProgramResolver;
  registry: FakeToolApprovalRegistry;
  consent: FakeLocalConsent;
  /** Navigateur utilisable sur l'ordinateur (`executable: null` : aucun). */
  locator: FakeBrowserLocator;
  installer: FakeBrowserInstaller;
  publisher: RecordingEventPublisher;
  logger: FakeLogger;
}

export function createToolHarness(
  shared: {
    fs?: InMemoryWorkspaceFileSystem;
    publisher?: RecordingEventPublisher;
  } = {},
): ToolHarness {
  const fs = shared.fs ?? new InMemoryWorkspaceFileSystem();
  fs.addDir(PLUGINS_ROOT);
  const hasher = new FakeHasher();
  const resolver = new FakeProgramResolver({ npx: "/usr/bin/npx", node: "/usr/bin/node" });
  const registry = new FakeToolApprovalRegistry();
  const consent = new FakeLocalConsent();
  const locator = new FakeBrowserLocator(null);
  const installer = new FakeBrowserInstaller(locator);
  const publisher = shared.publisher ?? new RecordingEventPublisher();
  const logger = new FakeLogger();
  const core = createToolCore({
    fs,
    hasher,
    registry,
    consent,
    locator,
    installer,
    publisher,
    logger,
    pluginsRoot: PLUGINS_ROOT,
  });
  return {
    core,
    fs,
    hasher,
    resolver,
    registry,
    consent,
    locator,
    installer,
    publisher,
    logger,
  };
}

/** Partie du cœur des outils dont dépend le cœur des sessions. */
export type { SessionToolsPort };

export const pluginRef = (over: Partial<Extract<ToolRef, { kind: "plugin" }>> = {}): ToolRef => ({
  kind: "plugin",
  id: "mon-plugin",
  name: "Mon plugin",
  path: "acme/outils",
  ...over,
});

/** Laisse se dérouler les étapes asynchrones déjà amorcées avant de regarder la demande locale affichée. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
