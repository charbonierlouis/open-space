import { beforeEach, describe, expect, it } from "vitest";
import type { DiscoveryNotice } from "../application/tool-discovery-bridge";
import { BridgeToolDiscovery } from "./bridge-tool-discovery";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
}

const importable = {
  entryId: "abc_DEF-123",
  origins: [{ source: "claude_code_project", project: "site" }, { source: "claude_desktop" }],
  secretCount: 2,
  storableSecretCount: 1,
  importable: true,
  tool: {
    id: "github",
    kind: "connector",
    name: "GitHub",
    transport: "http",
    url: "https://api.example.com/mcp",
  },
};

const refusedEntry = {
  entryId: "ref-1",
  origins: [{ source: "claude_desktop" }],
  secretCount: 1,
  storableSecretCount: 0,
  importable: false,
  refusal: "secret_in_args",
  kind: "connector",
  name: "Piégé",
  transport: "stdio",
};

describe("BridgeToolDiscovery", () => {
  let channel: FakeChannel;
  let bridge: BridgeToolDiscovery;
  let notices: DiscoveryNotice[];

  beforeEach(() => {
    channel = new FakeChannel();
    bridge = new BridgeToolDiscovery(channel);
    notices = [];
    bridge.subscribe((n) => notices.push(n));
  });

  describe("commandes", () => {
    it("discover envoie tools.discover sans paramètre", () => {
      expect(bridge.discover()).toBe(true);
      expect(channel.posted).toEqual([{ type: "tools.discover" }]);
    });

    it("discover renvoie false quand rien n'est parti", () => {
      channel.open = false;
      expect(bridge.discover()).toBe(false);
    });

    it("storeSecrets envoie les couples entryId → toolId, sans aucune valeur", () => {
      expect(bridge.storeSecrets("req-1", [{ entryId: "e1", toolId: "github" }])).toBe(true);
      expect(channel.posted).toEqual([
        {
          type: "tools.store_secrets",
          requestId: "req-1",
          entries: [{ entryId: "e1", toolId: "github" }],
        },
      ]);
    });

    it("storeSecrets borne le nombre de couples", () => {
      const many = Array.from({ length: 80 }, (_, i) => ({ entryId: `e${i}`, toolId: "x" }));
      bridge.storeSecrets("req-1", many);
      const sent = channel.posted[0]!.entries as unknown[];
      expect(sent).toHaveLength(50);
    });
  });

  describe("tools.discovered", () => {
    const message = (over: Record<string, unknown> = {}): ChannelMessage => ({
      type: "tools.discovered",
      sources: [
        { source: "claude_code_user", state: "ok" },
        { source: "claude_desktop", state: "absent" },
        { source: "claude_code_project", state: "invalid", project: "site" },
      ],
      entries: [importable, refusedEntry],
      truncated: true,
      ...over,
    });

    it("traduit la réponse en notice du domaine d'import", () => {
      channel.receive(message());
      expect(notices).toEqual([
        {
          type: "discovered",
          report: {
            sources: [
              { source: "claude_code_user", state: "ok" },
              { source: "claude_desktop", state: "absent" },
              { source: "claude_code_project", state: "invalid", project: "site" },
            ],
            entries: [
              {
                entryId: "abc_DEF-123",
                origins: [
                  { source: "claude_code_project", project: "site" },
                  { source: "claude_desktop" },
                ],
                secretCount: 2,
                storableSecretCount: 1,
                importable: true,
                tool: importable.tool,
              },
              {
                entryId: "ref-1",
                origins: [{ source: "claude_desktop" }],
                secretCount: 1,
                storableSecretCount: 0,
                importable: false,
                refusal: "secret_in_args",
                kind: "connector",
                name: "Piégé",
                transport: "stdio",
              },
            ],
            truncated: true,
          },
        },
      ]);
    });

    it("conserve le nom@marketplace et la version d'un plugin", () => {
      channel.receive(
        message({
          entries: [
            {
              ...refusedEntry,
              entryId: "p1",
              refusal: "outside_plugins_root",
              kind: "plugin",
              transport: undefined,
              plugin: "outils@marche",
              pluginVersion: "1.2.3",
            },
          ],
        }),
      );
      const report = (notices[0] as Extract<DiscoveryNotice, { type: "discovered" }>).report;
      expect(report.entries[0]).toMatchObject({ plugin: "outils@marche", pluginVersion: "1.2.3" });
    });

    it("recopie champ par champ : un champ en trop (secret) n'est jamais relayé", () => {
      channel.receive(
        message({
          entries: [
            {
              ...importable,
              env: { TOKEN: "ghp_secret" },
              tool: { ...importable.tool, headers: { A: "b" } },
            },
          ],
        }),
      );
      expect(JSON.stringify(notices)).not.toContain("ghp_secret");
      expect(JSON.stringify(notices)).not.toContain("headers");
    });

    it("écarte l'entrée mal formée sans perdre les autres", () => {
      channel.receive(message({ entries: [null, { importable: true }, importable] }));
      const report = (notices[0] as Extract<DiscoveryNotice, { type: "discovered" }>).report;
      expect(report.entries.map((e) => e.entryId)).toEqual(["abc_DEF-123"]);
    });

    it("ignore une réponse dont la forme est invalide", () => {
      channel.receive(message({ sources: "x" }));
      channel.receive(message({ entries: undefined }));
      channel.receive(message({ truncated: "oui" }));
      expect(notices).toEqual([]);
    });

    it("ignore une réponse rejouée (instantané ancien)", () => {
      channel.receive(message(), true);
      expect(notices).toEqual([]);
    });
  });

  describe("tools.secrets_stored", () => {
    it("traduit les issues par entrée", () => {
      channel.receive({
        type: "tools.secrets_stored",
        requestId: "req-1",
        results: [
          { entryId: "e1", toolId: "github", outcome: "stored" },
          { entryId: "e2", toolId: "notion", outcome: "expired" },
        ],
      });
      expect(notices).toEqual([
        {
          type: "secrets_stored",
          requestId: "req-1",
          results: [
            { entryId: "e1", toolId: "github", outcome: "stored" },
            { entryId: "e2", toolId: "notion", outcome: "expired" },
          ],
        },
      ]);
    });

    it("écarte une issue inconnue ou un résultat mal formé", () => {
      channel.receive({
        type: "tools.secrets_stored",
        requestId: "req-1",
        results: [
          { entryId: "e1", toolId: "github", outcome: "peut-être" },
          null,
          { entryId: "e2", toolId: "notion", outcome: "stored", value: "ghp_x" },
        ],
      });
      expect(notices).toEqual([
        {
          type: "secrets_stored",
          requestId: "req-1",
          results: [{ entryId: "e2", toolId: "notion", outcome: "stored" }],
        },
      ]);
      expect(JSON.stringify(notices)).not.toContain("ghp_x");
    });

    it("ignore une réponse sans requestId", () => {
      channel.receive({ type: "tools.secrets_stored", results: [] });
      expect(notices).toEqual([]);
    });
  });

  it("écarte une entrée sans storableSecretCount valide, ou supérieur à secretCount", () => {
    for (const storableSecretCount of [undefined, -1, 3, 0.5, "1"]) {
      channel.receive({
        type: "tools.discovered",
        sources: [],
        entries: [{ ...importable, storableSecretCount }],
        truncated: false,
      });
    }
    expect(notices).toEqual(
      Array.from({ length: 5 }, () => ({
        type: "discovered",
        report: { sources: [], entries: [], truncated: false },
      })),
    );
  });

  it("une erreur du bridge portant un requestId est signalée, sans son message", () => {
    channel.receive({ type: "error", message: "détail interne", requestId: "req-1" });
    expect(notices).toEqual([{ type: "secrets_error", requestId: "req-1" }]);
  });

  it("une erreur sans requestId est ignorée", () => {
    channel.receive({ type: "error", message: "x" });
    channel.receive({ type: "error", message: "x", requestId: "" });
    expect(notices).toEqual([]);
  });

  it("signale la perte du lien", () => {
    channel.unlink();
    expect(notices).toEqual([{ type: "unlinked" }]);
  });

  it("ignore les autres messages", () => {
    channel.receive({ type: "tools.checked", tools: [] });
    expect(notices).toEqual([]);
  });
});
