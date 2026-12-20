import { MAX_DISCOVERED_TOOL_ORIGINS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { pluginCandidateOf, type ImportCandidate } from "./candidate";
import { mergeCandidates } from "./merge";

const plugin = (path: string): ImportCandidate =>
  pluginCandidateOf(
    { plugin: "acme-tools@acme-market", version: "1.0", installPath: "/x" },
    { kind: "inside", segments: path.split("/") },
  );

describe("mergeCandidates : clé de doublon et fusion des origines", () => {
  it("même chemin de plugin lu deux fois : une entrée, une origine", () => {
    const merged = mergeCandidates([
      { candidate: plugin("cache/a"), origin: { source: "claude_code_plugins" } },
      { candidate: plugin("cache/a"), origin: { source: "claude_code_plugins" } },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.origins).toEqual([{ source: "claude_code_plugins" }]);
    expect(merged[0]!.originsTruncated).toBe(false);
  });

  it("chemins différents : entrées distinctes, ordre de première apparition", () => {
    const merged = mergeCandidates([
      { candidate: plugin("cache/b"), origin: { source: "claude_code_plugins" } },
      { candidate: plugin("cache/a"), origin: { source: "claude_code_plugins" } },
    ]);
    expect(merged.map((entry) => entry.candidate.key)).toEqual([
      "plugin|cache/b",
      "plugin|cache/a",
    ]);
  });

  it("origines coupées à MAX_DISCOVERED_TOOL_ORIGINS : originsTruncated", () => {
    const occurrences = Array.from({ length: MAX_DISCOVERED_TOOL_ORIGINS + 3 }, () => ({
      candidate: plugin("cache/a"),
      origin: { source: "claude_code_plugins" as const },
    }));
    const [merged] = mergeCandidates(occurrences);
    expect(merged!.origins.length).toBeLessThanOrEqual(MAX_DISCOVERED_TOOL_ORIGINS);
  });

  it("liste vide : rien", () => {
    expect(mergeCandidates([])).toEqual([]);
  });
});
