import { describe, expect, it, vi } from "vitest";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeMcpCli,
} from "../testing/fake-claude-connector-ports";
import { FakeConnectorTrustRegistry } from "../testing/fake-connector-trust-registry";
import { FakeLogger } from "../testing/fake-logger";
import { FakeLocalConsent } from "../testing/fake-tool-ports";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { ListConnectors } from "./list-connectors";
import { RemoveConnector } from "./remove-connector";

const user = (name: string, extra: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name,
  status: "connected",
  source: "user",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  ...extra,
});

function setup(servers: RawMcpServer[]) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const trust = new FakeConnectorTrustRegistry();
  trust.trust({ source: "user", name: "figma", fingerprint: "f1" });
  trust.trust({ source: "claudeai", name: "claude.ai Notion", fingerprint: "n1" });
  const logger = new FakeLogger();
  const publisher = new RecordingEventPublisher();
  const list = new ListConnectors({ catalog, publisher, logger, trust });
  return { catalog, trust, logger, publisher, list };
}

const names = (trust: FakeConnectorTrustRegistry) => trust.list().map((e) => e.name);

describe("ListConnectors : purge des autorisations automatiques (#296)", () => {
  it("un connecteur absent d'une liste ok complète est purgé, les présents restent", async () => {
    const t = setup([
      user("figma"),
      user("claude.ai Notion", { source: "claudeai", transport: "claudeai-proxy" }),
    ]);
    await t.list.execute();
    expect(names(t.trust)).toEqual(["figma", "claude.ai Notion"]);
    t.catalog.servers = [user("autre")];
    await t.list.execute({ refresh: true });
    expect(names(t.trust)).toEqual([]);
  });

  it("une lecture en échec (unavailable) ne purge rien", async () => {
    const t = setup([user("figma")]);
    t.catalog.failure = new Error("x");
    await t.list.execute();
    expect(names(t.trust)).toEqual(["figma", "claude.ai Notion"]);
  });

  it("une liste tronquée ne purge rien", async () => {
    const many = Array.from({ length: 200 }, (_, i) => user(`s${String(i).padStart(3, "0")}`));
    const t = setup(many);
    const listing = await t.list.execute();
    expect(listing).toMatchObject({ state: "ok", truncated: true });
    expect(names(t.trust)).toEqual(["figma", "claude.ai Notion"]);
  });

  it("la même entrée sous une autre portée est purgée", async () => {
    const t = setup([user("figma", { source: "claudeai", transport: "claudeai-proxy" })]);
    await t.list.execute();
    expect(t.trust.list().map((e) => `${e.source}:${e.name}`)).toEqual([]);
  });

  it("un disque qui échoue ne fait pas échouer la liste : journal sans détail", async () => {
    const t = setup([user("autre")]);
    t.trust.forget = () => {
      throw new Error("secret-disque");
    };
    expect(await t.list.execute()).toMatchObject({ state: "ok" });
    expect(JSON.stringify(t.logger)).not.toContain("secret-disque");
  });
});

describe("RemoveConnector : efface l'autorisation (#296)", () => {
  async function removing() {
    const t = setup([
      user("figma"),
      user("autre"),
      user("claude.ai Notion", { source: "claudeai", transport: "claudeai-proxy" }),
    ]);
    await t.list.execute();
    const consent = new FakeLocalConsent();
    const cli = new FakeClaudeMcpCli();
    cli.onRemove = () => {
      t.catalog.servers = [
        user("autre"),
        user("claude.ai Notion", { source: "claudeai", transport: "claudeai-proxy" }),
      ];
    };
    const remove = new RemoveConnector({
      list: t.list,
      cli,
      consent,
      logger: t.logger,
      trust: t.trust,
    });
    return { ...t, consent, cli, remove };
  }

  it("après le retrait réussi, l'entrée du connecteur est effacée", async () => {
    const t = await removing();
    const pending = t.remove.execute({
      requestId: "r1",
      name: "figma",
      origin: "https://o.example",
    });
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ type: "connector.removed" });
    expect(names(t.trust)).toEqual(["claude.ai Notion"]);
  });

  it("refus de l'utilisateur : l'autorisation reste", async () => {
    const t = await removing();
    const pending = t.remove.execute({
      requestId: "r1",
      name: "figma",
      origin: "https://o.example",
    });
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: false });
    expect(await pending).toMatchObject({ type: "connector.remove_failed" });
    expect(names(t.trust)).toContain("figma");
  });
});
