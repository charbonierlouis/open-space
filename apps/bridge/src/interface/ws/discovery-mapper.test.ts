import { describe, expect, it } from "vitest";
import type { DiscoveryOutcome } from "../../domain/tools/discovery/discovery-outcome";
import { toToolsDiscovered, toToolsSecretsStored } from "./discovery-mapper";

const OUTCOME: DiscoveryOutcome = {
  sources: [
    { source: "claude_code_user", state: "ok" },
    { source: "claude_code_project", state: "invalid", project: "shop" },
  ],
  entries: [
    {
      entryId: "e1",
      origins: [{ source: "claude_code_project", project: "shop" }],
      secretCount: 2,
      importable: true,
      tool: {
        kind: "connector",
        id: "api",
        name: "API",
        transport: "http",
        url: "https://a.example/mcp",
      },
    },
    {
      entryId: "e2",
      origins: [{ source: "claude_code_plugins" }],
      secretCount: 0,
      plugin: "acme@market",
      pluginVersion: "1.0",
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "acme",
    },
    {
      entryId: "e3",
      origins: [{ source: "claude_desktop" }],
      secretCount: 1,
      importable: false,
      refusal: "shell_metacharacter",
      kind: "connector",
      name: "sh",
      transport: "stdio",
    },
  ],
  truncated: false,
};

describe("toToolsDiscovered — tools.discovered (#148)", () => {
  // TODO(#148) : `storableSecretCount` vaut provisoirement `secretCount` ; le domaine devra compter
  // les seuls en-têtes et variables `env` littéraux (bridge-engineer).
  it("recopie champ par champ la forme du contrat", () => {
    expect(toToolsDiscovered(OUTCOME)).toEqual({
      type: "tools.discovered",
      sources: [
        { source: "claude_code_user", state: "ok" },
        { source: "claude_code_project", state: "invalid", project: "shop" },
      ],
      entries: [
        {
          entryId: "e1",
          origins: [{ source: "claude_code_project", project: "shop" }],
          secretCount: 2,
          storableSecretCount: 2,
          importable: true,
          tool: {
            kind: "connector",
            id: "api",
            name: "API",
            transport: "http",
            url: "https://a.example/mcp",
          },
        },
        {
          entryId: "e2",
          origins: [{ source: "claude_code_plugins" }],
          secretCount: 0,
          storableSecretCount: 0,
          plugin: "acme@market",
          pluginVersion: "1.0",
          importable: false,
          refusal: "outside_plugins_root",
          kind: "plugin",
          name: "acme",
        },
        {
          entryId: "e3",
          origins: [{ source: "claude_desktop" }],
          secretCount: 1,
          storableSecretCount: 1,
          importable: false,
          refusal: "shell_metacharacter",
          kind: "connector",
          name: "sh",
          transport: "stdio",
        },
      ],
      truncated: false,
    });
  });

  it("un champ superflu du domaine (secrets, clé, chemin) n'atteint jamais le message", () => {
    const leaky = {
      ...OUTCOME,
      entries: OUTCOME.entries.map((entry) => ({
        ...entry,
        secrets: { env: { T: "FAUXSECRET" } },
        key: "connector|http|x",
        installPath: "/home/alice/.claude",
      })),
      sources: OUTCOME.sources.map((source) => ({ ...source, path: "/home/alice/.claude.json" })),
    } as DiscoveryOutcome;
    const json = JSON.stringify(toToolsDiscovered(leaky));
    expect(json).not.toMatch(/FAUX|alice|installPath|secrets|connector\|http/);
  });

  it("une entrée refusée ne porte ni commande, ni URL, ni chemin, même si le domaine en portait", () => {
    const refused = toToolsDiscovered({
      ...OUTCOME,
      entries: [
        { ...OUTCOME.entries[2]!, command: "sh -c x", url: "https://x", path: "/p" } as never,
      ],
    }).entries[0]!;
    expect(refused).not.toHaveProperty("command");
    expect(refused).not.toHaveProperty("url");
    expect(refused).not.toHaveProperty("path");
    expect(refused).not.toHaveProperty("tool");
  });
});

describe("toToolsSecretsStored — tools.secrets_stored (#148)", () => {
  it("requestId et une issue par couple, sans autre champ", () => {
    expect(
      toToolsSecretsStored("req-1", [
        { entryId: "e1", toolId: "api", outcome: "stored", secret: "FAUX" } as never,
      ]),
    ).toEqual({
      type: "tools.secrets_stored",
      requestId: "req-1",
      results: [{ entryId: "e1", toolId: "api", outcome: "stored" }],
    });
  });
});
