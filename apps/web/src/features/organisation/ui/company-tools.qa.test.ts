import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConnectFeaturedConnector } from "../application/connect-featured-connector";
import type { CompanyApiFailure } from "../application/company-api";
import type { ToolsApi } from "../application/tools-api";
import { applyToolLinkNotice, EMPTY_TOOL_LINK_STATE } from "./tool-link-state";
import {
  FEATURED_CONNECTORS,
  featuredConnectorDraft,
  featuredConnectorId,
} from "../domain/catalogue/featured-connectors";
import { createTool, type ToolRef } from "../domain/tool";
import { BridgeToolLink } from "../infrastructure/bridge-tool-link";
import type { ChannelLike, ChannelMessage } from "../infrastructure/bridge-task-execution-link";
import { AssistantVersionProvider } from "./assistant-restriction-context";
import { CompanyToolsEditor } from "./company-tools-editor";
import { companyToolsView, connectOutcomeMessage, type ToolLinks } from "./company-tools-view";

// Recette (QA) de l'issue #193 : parcours « Connecter » de bout en bout côté web, avec le vrai
// cas d'usage, la vraie couche anti-corruption (BridgeToolLink) et un canal simulé (aucun réseau).

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage): void {
    for (const l of this.listeners) l({ type: "message", message });
  }
}

const slack = FEATURED_CONNECTORS[0]!;

function fakeTools(refuse?: CompanyApiFailure) {
  const added: ToolRef[] = [];
  const api: Pick<ToolsApi, "add"> = {
    add: async (draft) => {
      if (refuse) return { ok: false, error: refuse };
      const created = createTool(draft);
      if (!created.ok) throw new Error("brouillon invalide");
      added.push(created.value);
      return { ok: true, value: created.value };
    },
  };
  return { api, added };
}

function setup(refuse?: CompanyApiFailure) {
  const channel = new FakeChannel();
  const bridge = new BridgeToolLink(channel, () => 19);
  let state = EMPTY_TOOL_LINK_STATE;
  bridge.subscribe((notice) => (state = applyToolLinkNotice(state, notice)));
  const tools = fakeTools(refuse);
  const connect = new ConnectFeaturedConnector(tools.api, bridge);
  const links = (): ToolLinks => ({ bridgeLinked: true, reports: state.reports });
  return { channel, connect, tools, links };
}

describe("#193 critère 1 : liste proposée", () => {
  it("l'écran affiche Slack, Jira, GitHub, GitLab dans cet ordre, sans Notion / Google Drive / Linear", () => {
    const view = companyToolsView({ tools: [], links: { bridgeLinked: true, reports: {} } });
    expect(view.featured.map((row) => row.name)).toEqual(["Slack", "Jira", "GitHub", "GitLab"]);
    const html = renderToStaticMarkup(
      createElement(CompanyToolsEditor, {
        tools: [],
        links: { bridgeLinked: true, reports: {} },
        onConnect: async () => null,
        onAdd: async () => null,
        onRemove: async () => null,
      }),
    );
    for (const absent of ["Notion", "Google Drive", "Linear"]) expect(html).not.toContain(absent);
    const positions = ["Slack", "Jira", "GitHub", "GitLab"].map((n) => html.indexOf(`>${n}<`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});

describe("#193 critère 2 : « Connecter » ajoute puis envoie tool.link", () => {
  it("poste tool.link avec le bon outil, après l'ajout, sans champ ni secret", async () => {
    const { channel, connect, tools } = setup();
    const outcome = await connect.execute(slack);
    expect(outcome).toMatchObject({ ok: true, linkRequested: true });
    expect(tools.added.map((t) => t.id)).toEqual(["slack"]);
    expect(channel.posted).toHaveLength(1);
    expect(channel.posted[0]).toMatchObject({
      type: "tool.link",
      tool: { id: "slack", transport: "http", url: slack.url },
    });
    expect(JSON.stringify(channel.posted[0])).not.toMatch(/token|secret|key|header/i);
  });

  it("chacun des quatre connecteurs envoie tool.link pour son propre outil", async () => {
    for (const connector of FEATURED_CONNECTORS) {
      const { channel, connect } = setup();
      await connect.execute(connector);
      expect(channel.posted[0]).toMatchObject({
        type: "tool.link",
        tool: { id: featuredConnectorId(connector), url: connector.url },
      });
    }
  });
});

describe("#193 critère 3 : tool.status met la ligne à jour sans recharger", () => {
  it("connecting -> « Connexion en cours… », puis linked -> « Connecté »", async () => {
    const { channel, connect, tools, links } = setup();
    await connect.execute(slack);
    const row = () =>
      companyToolsView({ tools: tools.added, links: links(), bridgeVersion: 19 }).featured[0]!;

    channel.receive({ type: "tool.status", toolId: "slack", status: "connecting" });
    expect(row().state).toBe("connecting");
    expect(row().statusText).toContain("Connexion en cours…");

    channel.receive({ type: "tool.status", toolId: "slack", status: "awaiting_local_approval" });
    expect(row().statusText).toContain("Connexion en cours…");

    channel.receive({ type: "tool.status", toolId: "slack", status: "linked" });
    expect(row().state).toBe("connected");
    expect(row().statusText).toBe("Connecté");
    expect(row().canRemove).toBe(true);
    expect(row().action).toBeNull();
  });
});

describe("#193 critère 4 : échecs et refus", () => {
  it.each(["changed", "expired", "unreachable", "invalid", "unsupported"] as const)(
    "statut %s : échec avec « Réessayer »",
    async (status) => {
      const { channel, connect, tools, links } = setup();
      await connect.execute(slack);
      channel.receive({ type: "tool.status", toolId: "slack", status, message: "Refusé." });
      const row = companyToolsView({ tools: tools.added, links: links(), bridgeVersion: 19 })
        .featured[0]!;
      expect(row.state).toBe("failed");
      expect(row.statusText).toContain("Refusé.");
      expect(row.action).toMatchObject({ kind: "retry", label: "Réessayer", disabled: false });
    },
  );

  it("« Réessayer » ne réajoute pas l'outil mais redemande tool.link", async () => {
    const { channel, connect, tools } = setup();
    await connect.execute(slack);
    await connect.execute(slack, tools.added[0]);
    expect(tools.added).toHaveLength(1);
    expect(channel.posted.filter((m) => m.type === "tool.link")).toHaveLength(2);
  });

  it("refus de l'ajout par l'API : message sur la ligne, aucun tool.link", async () => {
    const { channel, connect } = setup({
      kind: "rejected",
      code: "too_many",
      message: "Trop d'outils.",
    });
    const outcome = await connect.execute(slack);
    expect(outcome.ok).toBe(false);
    expect(connectOutcomeMessage(outcome)).toBe("Trop d'outils.");
    expect(channel.posted).toEqual([]);
  });

  it("API indisponible : message clair, aucun tool.link", async () => {
    const { channel, connect } = setup({ kind: "unavailable" });
    const outcome = await connect.execute(slack);
    expect(connectOutcomeMessage(outcome)).toMatch(/pas disponibles/);
    expect(channel.posted).toEqual([]);
  });
});

describe("#193 critère 5 : une seule source, entrée sans adresse valide refusée", () => {
  it("une entrée sans adresse (vide, http, ftp, avec secret) est refusée par createTool", () => {
    for (const url of [
      "",
      "http://mcp.slack.com/mcp",
      "ftp://mcp.slack.com/mcp",
      "https://user:pass@mcp.slack.com/mcp",
      "https://mcp.slack.com/mcp?token=abc",
    ]) {
      expect(createTool(featuredConnectorDraft({ name: "Slack", url })).ok, url).toBe(false);
    }
  });

  it("le composant et le modèle de vue ne codent aucun nom de connecteur en dur", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["company-tools-view.ts", "company-tools-editor.tsx"]) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(source, file).not.toMatch(/mcp\.slack\.com|githubcopilot|atlassian|gitlab\.com/);
      expect(source, file).not.toMatch(/CONNECTOR_SUGGESTIONS/);
    }
  });
});

describe("#193 contrôles complémentaires", () => {
  const html = (links: ToolLinks | undefined, version: number | null, tools: ToolRef[] = []) =>
    renderToStaticMarkup(
      createElement(
        AssistantVersionProvider,
        { version } as ComponentProps<typeof AssistantVersionProvider>,
        createElement(CompanyToolsEditor, {
          tools,
          links,
          onConnect: async () => null,
          onAdd: async () => null,
          onRemove: async () => null,
        }),
      ),
    );

  it("bridge non relié : « Reliez d'abord votre ordinateur » sur chaque ligne, aucun bouton Connecter", () => {
    const out = html({ bridgeLinked: false, reports: {} }, 19);
    expect(out.split("Reliez d&#x27;abord votre ordinateur").length - 1).toBeGreaterThanOrEqual(4);
    expect(out).not.toMatch(/Connecter (Slack|Jira|GitHub|GitLab)/);
  });

  it("bridge plus ancien que v19 : notice de mise à jour, jamais « Connecter »", () => {
    for (const version of [1, 17, 18]) {
      const view = companyToolsView({
        tools: [],
        links: { bridgeLinked: true, reports: {} },
        bridgeVersion: version,
      });
      for (const row of view.featured) {
        expect(row.state).toBe("update-bridge");
        expect(row.statusText).toBe("Mettez à jour l'assistant pour vous connecter");
        expect(row.action?.kind).not.toBe("connect");
      }
    }
    const v19 = companyToolsView({
      tools: [],
      links: { bridgeLinked: true, reports: {} },
      bridgeVersion: 19,
    });
    expect(v19.featured.every((row) => row.state === "available")).toBe(true);
  });

  it("parcours principal : aucun « serveur MCP » ni « transport », cibles de 44 px, role=status par ligne", () => {
    const out = html({ bridgeLinked: true, reports: {} }, 19);
    const main = out.slice(0, out.indexOf("Avancé") >= 0 ? out.indexOf("Avancé") : out.length);
    expect(main).not.toMatch(/serveur MCP|transport/i);
    expect((out.match(/role="status"/g) ?? []).length).toBeGreaterThanOrEqual(4);
    const buttons = [...out.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    const connect = buttons.filter((b) => /aria-label="Connecter /.test(b));
    expect(connect).toHaveLength(4);
    for (const b of connect) expect(b).toContain("min-h-11");
  });
});
