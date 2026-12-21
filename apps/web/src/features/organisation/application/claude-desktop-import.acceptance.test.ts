import { describe, expect, it } from "vitest";
import type { ClaudeConnector, ClaudeDesktopConnectorEntry } from "@open-space/shared/domain";
import {
  INITIAL_CONNECTORS_STATE,
  applyConnectorsEvent,
  type ConnectorsState,
} from "./claude-connectors-state";
import type {
  ClaudeConnectorsBridge,
  ConnectorImportOutcome,
  ClaudeDesktopDiscovery,
} from "./claude-connectors-bridge";
import { buildClaudeDesktopGroup } from "./claude-desktop-import-list";
import { ImportClaudeDesktopConnectors } from "./import-claude-desktop-connectors";
import { applyImportFlow, startImportFlow } from "./tool-import-flow";

/**
 * Parcours d'acceptation de #359 avec un faux bridge en mémoire : un serveur `youtube` dans Claude
 * Desktop, absent de Claude Code. Après l'accord, la diffusion `connectors.listed` (déjà en place) met
 * la section « Connecteurs de Claude Code » à jour sans rechargement.
 */
const youtube: ClaudeDesktopConnectorEntry = {
  entryId: "yt",
  sourceName: "youtube",
  secretCount: 2,
  transport: "stdio",
  program: "youtube-mcp.exe",
  importable: true,
  name: "youtube",
};

class FakeBridge {
  connectors: ClaudeConnector[] = [];
  readonly listeners = new Set<(list: readonly ClaudeConnector[]) => void>();
  readonly approvals: string[] = [];
  discovery: ClaudeDesktopDiscovery = { state: "ok", entries: [youtube], truncated: false };

  async importFromClaudeDesktop(entryId: string): Promise<ConnectorImportOutcome> {
    const entry =
      this.discovery.state === "ok" && this.discovery.entries.find((e) => e.entryId === entryId);
    if (!entry || !entry.importable) return { ok: false, reason: "unknown_entry" };
    this.approvals.push(entry.name);
    this.connectors = [
      ...this.connectors,
      {
        name: entry.name,
        scope: "user",
        removable: true,
        transport: "stdio",
        program: "youtube-mcp.exe",
        status: "connected",
      },
    ];
    for (const listener of this.listeners) listener(this.connectors);
    return { ok: true, name: entry.name };
  }
}

describe("acceptation #359 : importer youtube depuis Claude Desktop", () => {
  it("la liste montre youtube avec ses secrets, l'import l'ajoute, la section Connecteurs le voit", async () => {
    const bridge = new FakeBridge();
    let connectorsState: ConnectorsState = INITIAL_CONNECTORS_STATE;
    bridge.listeners.add((connectors) => {
      connectorsState = applyConnectorsEvent(connectorsState, {
        type: "listed",
        list: { state: "ok", connectors, truncated: false },
      });
    });

    let flow = applyImportFlow(startImportFlow({ desktop: true }), {
      type: "discovered",
      report: { sources: [], entries: [], truncated: false },
    });
    flow = applyImportFlow(flow, {
      type: "claude_desktop_discovered",
      discovery: bridge.discovery,
    });
    if (flow.phase !== "ready" || flow.desktop?.state !== "ok") throw new Error("liste attendue");

    const group = buildClaudeDesktopGroup({
      desktop: flow.desktop,
      connectorNames: [],
      selection: flow.claudeDesktopSelection!,
    });
    expect(group.entries[0]).toMatchObject({
      name: "youtube",
      secretsNote: "2 secrets repris de Claude Desktop, jamais affichés",
    });

    flow = applyImportFlow(flow, { type: "claude_desktop_toggle", entryId: "yt" });
    if (flow.phase !== "ready") throw new Error("prêt attendu");
    const importing = applyImportFlow(flow, { type: "importing" });
    if (importing.phase !== "importing") throw new Error("import attendu");
    const announced: (string | null)[] = [];
    const rows = await new ImportClaudeDesktopConnectors({
      bridge: bridge as unknown as Pick<ClaudeConnectorsBridge, "importFromClaudeDesktop">,
    }).execute({
      entries: importing.desktop?.state === "ok" ? importing.desktop.entries : [],
      connectorNames: [],
      selection: importing.claudeDesktopSelection!,
      onWaiting: (name) => announced.push(name),
    });

    expect(announced[0]).toBe("youtube");
    expect(bridge.approvals).toEqual(["youtube"]);
    expect(rows).toEqual([
      { entryId: "yt", name: "youtube", outcome: { ok: true, name: "youtube" } },
    ]);
    expect(connectorsState.list).toMatchObject({
      state: "ok",
      connectors: [{ name: "youtube", scope: "user" }],
    });
  });
});
