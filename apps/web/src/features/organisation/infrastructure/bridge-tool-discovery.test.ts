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
  origins: [{ source: "claude_code_plugins" }],
  importable: true,
  plugin: "outils@marche",
  pluginVersion: "1.2.3",
  tool: { id: "outils", kind: "plugin", name: "Outils", path: "plugins/outils" },
};

const refusedEntry = {
  entryId: "ref-1",
  origins: [{ source: "claude_code_plugins" }],
  importable: false,
  refusal: "outside_plugins_root",
  kind: "plugin",
  name: "Piégé",
};

describe("BridgeToolDiscovery : plugins installés (#148, #290)", () => {
  let channel: FakeChannel;
  let bridge: BridgeToolDiscovery;
  let notices: DiscoveryNotice[];

  beforeEach(() => {
    channel = new FakeChannel();
    bridge = new BridgeToolDiscovery(channel);
    notices = [];
    bridge.subscribe((n) => notices.push(n));
  });

  it("discover envoie tools.discover sans paramètre, et rend false quand rien n'est parti", () => {
    expect(bridge.discover()).toBe(true);
    expect(channel.posted).toEqual([{ type: "tools.discover" }]);
    channel.open = false;
    expect(bridge.discover()).toBe(false);
  });

  it("n'a plus de rangement de secrets", () => {
    expect(bridge).not.toHaveProperty("storeSecrets");
  });

  describe("tools.discovered", () => {
    const message = (over: Record<string, unknown> = {}): ChannelMessage => ({
      type: "tools.discovered",
      sources: [{ source: "claude_code_plugins", state: "ok" }],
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
            sources: [{ source: "claude_code_plugins", state: "ok" }],
            entries: [
              {
                entryId: "abc_DEF-123",
                origins: [{ source: "claude_code_plugins" }],
                importable: true,
                plugin: "outils@marche",
                pluginVersion: "1.2.3",
                tool: importable.tool,
              },
              {
                entryId: "ref-1",
                origins: [{ source: "claude_code_plugins" }],
                importable: false,
                refusal: "outside_plugins_root",
                kind: "plugin",
                name: "Piégé",
              },
            ],
            truncated: true,
          },
        },
      ]);
    });

    it("recopie champ par champ : un champ en trop (secret, commande, adresse) n'est jamais relayé", () => {
      channel.receive(
        message({
          entries: [
            {
              ...importable,
              env: { TOKEN: "ghp_secret" },
              secretCount: 2,
              tool: {
                ...importable.tool,
                headers: { A: "b" },
                command: "npx x",
                url: "https://x.example.com",
              },
            },
          ],
        }),
      );
      const text = JSON.stringify(notices);
      expect(text).not.toContain("ghp_secret");
      expect(text).not.toContain("headers");
      expect(text).not.toContain("npx x");
      expect(text).not.toContain("secretCount");
    });

    it("écarte une entrée de connecteur (plus un type d'outil) et une entrée mal formée, sans perdre les autres", () => {
      channel.receive(
        message({
          entries: [
            null,
            { importable: true },
            { ...importable, entryId: "conn", tool: { ...importable.tool, kind: "connector" } },
            importable,
          ],
        }),
      );
      const report = (notices[0] as Extract<DiscoveryNotice, { type: "discovered" }>).report;
      expect(report.entries.map((e) => e.entryId)).toEqual(["abc_DEF-123"]);
    });

    it("écarte une source inconnue et un identifiant d'entrée invalide", () => {
      channel.receive(
        message({
          sources: [
            { source: "claude_desktop", state: "ok" },
            { source: "claude_code_plugins", state: "ok" },
          ],
          entries: [{ ...importable, entryId: "a b" }],
        }),
      );
      expect(notices).toEqual([
        {
          type: "discovered",
          report: {
            sources: [{ source: "claude_code_plugins", state: "ok" }],
            entries: [],
            truncated: true,
          },
        },
      ]);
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

  it("ignore les erreurs du bridge : plus aucune demande n'attend de réponse ici", () => {
    channel.receive({ type: "error", message: "détail interne", requestId: "req-1" });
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
