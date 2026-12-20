import { describe, expect, it } from "vitest";
import type { DiscoveryOutcome } from "../../domain/tools/discovery/discovery-outcome";
import { toToolsDiscovered } from "./discovery-mapper";

const OUTCOME: DiscoveryOutcome = {
  sources: [{ source: "claude_code_plugins", state: "ok" }],
  entries: [
    {
      entryId: "e1",
      origins: [{ source: "claude_code_plugins" }],
      plugin: "acme@market",
      pluginVersion: "1.0",
      importable: true,
      tool: { kind: "plugin", id: "acme", name: "acme", path: "cache/acme" },
    },
    {
      entryId: "e2",
      origins: [{ source: "claude_code_plugins" }],
      plugin: "autre@market",
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "autre",
    },
  ],
  truncated: false,
};

describe("toToolsDiscovered : tools.discovered (#148, #290)", () => {
  it("recopie champ par champ la forme du contrat", () => {
    expect(toToolsDiscovered(OUTCOME)).toEqual({
      type: "tools.discovered",
      sources: [{ source: "claude_code_plugins", state: "ok" }],
      entries: [
        {
          entryId: "e1",
          origins: [{ source: "claude_code_plugins" }],
          plugin: "acme@market",
          pluginVersion: "1.0",
          importable: true,
          tool: { kind: "plugin", id: "acme", name: "acme", path: "cache/acme" },
        },
        {
          entryId: "e2",
          origins: [{ source: "claude_code_plugins" }],
          plugin: "autre@market",
          importable: false,
          refusal: "outside_plugins_root",
          kind: "plugin",
          name: "autre",
        },
      ],
      truncated: false,
    });
  });

  it("un champ superflu du domaine n'atteint jamais le message", () => {
    const polluted = {
      ...OUTCOME,
      entries: [{ ...OUTCOME.entries[0]!, installPath: "/home/alice/secret" }],
    } as unknown as DiscoveryOutcome;
    expect(JSON.stringify(toToolsDiscovered(polluted))).not.toContain("/home/alice");
  });
});
