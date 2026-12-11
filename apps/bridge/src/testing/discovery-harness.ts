import { createDiscoveryCore, type DiscoveryCore } from "../application/discovery-core";
import type { KnownProjects } from "../application/discover-installed-tools";
import { FakeClock } from "./fake-clock";
import { FakeClaudeConfigReader, FakeDiscoveryEntryIds } from "./fake-claude-config-reader";
import { createToolHarness, PLUGINS_ROOT, type ToolHarness } from "./tool-harness";

/** Dossier de projet connu du bridge, pour les tests de découverte. */
export const SHOP_DIRECTORY = "/ws/shop";

/** Découverte des outils installés dans Claude, câblée sur des doubles en mémoire. */
export interface DiscoveryHarness {
  tools: ToolHarness;
  core: DiscoveryCore;
  reader: FakeClaudeConfigReader;
  clock: FakeClock;
  /** Projets connus du bridge (ceux que liste `ListProjects`). */
  projects: { projects: Array<{ name: string; directory: string }>; truncated: boolean };
}

export function createDiscoveryHarness(): DiscoveryHarness {
  const tools = createToolHarness();
  const reader = new FakeClaudeConfigReader();
  const clock = new FakeClock(1_000);
  const projects: DiscoveryHarness["projects"] = {
    projects: [{ name: "shop", directory: SHOP_DIRECTORY }],
    truncated: false,
  };
  const known: KnownProjects = { listDirectories: () => projects };
  const core = createDiscoveryCore({
    reader,
    projects: known,
    fs: tools.fs,
    ids: new FakeDiscoveryEntryIds(),
    clock,
    logger: tools.logger,
    pluginsRoot: PLUGINS_ROOT,
    inspector: tools.core.inspector,
    credentials: tools.credentials,
    approvals: tools.registry,
  });
  return { tools, core, reader, clock, projects };
}
