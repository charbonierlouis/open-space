import { createDiscoveryCore, type DiscoveryCore } from "../application/discovery-core";
import { FakeClaudeConfigReader, FakeDiscoveryEntryIds } from "./fake-claude-config-reader";
import { createToolHarness, PLUGINS_ROOT, type ToolHarness } from "./tool-harness";

/** Découverte des plugins installés dans Claude, câblée sur des doubles en mémoire. */
export interface DiscoveryHarness {
  tools: ToolHarness;
  core: DiscoveryCore;
  reader: FakeClaudeConfigReader;
}

export function createDiscoveryHarness(): DiscoveryHarness {
  const tools = createToolHarness();
  const reader = new FakeClaudeConfigReader();
  const core = createDiscoveryCore({
    reader,
    fs: tools.fs,
    ids: new FakeDiscoveryEntryIds(),
    logger: tools.logger,
    pluginsRoot: PLUGINS_ROOT,
  });
  return { tools, core, reader };
}
