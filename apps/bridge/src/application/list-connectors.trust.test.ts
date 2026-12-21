import { describe, expect, it } from "vitest";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import { FakeClaudeConnectorCatalog } from "../testing/fake-claude-connector-ports";
import { FakeConnectorTrustRegistry } from "../testing/fake-connector-trust-registry";
import { FakeLogger } from "../testing/fake-logger";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { ListConnectors } from "./list-connectors";

const server = (name: string, extra: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name,
  status: "connected",
  source: "user",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  fingerprint: `empreinte-${name}`,
  ...extra,
});

function setup(servers: RawMcpServer[], withRegistry = true) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const publisher = new RecordingEventPublisher();
  const registry = new FakeConnectorTrustRegistry();
  const list = new ListConnectors({
    catalog,
    publisher,
    logger: new FakeLogger(),
    ...(withRegistry ? { trust: registry } : {}),
  });
  return { catalog, publisher, registry, list };
}

const autoAllowedOf = (listing: Awaited<ReturnType<ListConnectors["execute"]>>) =>
  listing.state === "ok" ? listing.connectors.map((c) => [c.name, c.autoAllowed]) : [];

describe("ListConnectors : champ autoAllowed (#297)", () => {
  it("vrai seulement pour (source, nom, empreinte) enregistrés ; faux pour le reste, géré compris", async () => {
    const t = setup([
      server("figma"),
      server("notion"),
      server("compta", { source: "managed" }),
      server("sans-empreinte", { fingerprint: undefined }),
    ]);
    t.registry.trust({ source: "user", name: "figma", fingerprint: "empreinte-figma" });
    t.registry.trust({ source: "user", name: "notion", fingerprint: "ancienne" });
    expect(autoAllowedOf(await t.list.execute())).toEqual([
      ["figma", true],
      ["notion", false],
      ["sans-empreinte", false],
      ["compta", false],
    ]);
  });

  it("même nom d'une autre source : jamais autorisé", async () => {
    const t = setup([server("figma", { source: "claudeai", transport: "claudeai-proxy" })]);
    t.registry.trust({ source: "user", name: "figma", fingerprint: "empreinte-figma" });
    expect(autoAllowedOf(await t.list.execute())).toEqual([["figma", false]]);
  });

  it("sans registre : aucun champ autoAllowed (liste inchangée)", async () => {
    const t = setup([server("figma")], false);
    const listing = await t.list.execute();
    expect(listing.state === "ok" && "autoAllowed" in listing.connectors[0]!).toBe(false);
  });

  it("une empreinte qui change hors d'Open Space diffuse la liste avec autoAllowed false", async () => {
    const t = setup([server("figma")]);
    t.registry.trust({ source: "user", name: "figma", fingerprint: "empreinte-figma" });
    await t.list.execute();
    t.catalog.servers = [server("figma", { fingerprint: "modifiee" })];
    await t.list.execute({ refresh: true });
    const events = t.publisher.ofKind("ConnectorsListed");
    expect(events).toHaveLength(1);
    expect(autoAllowedOf(events[0]!.listing)).toEqual([["figma", false]]);
  });

  it("un changement d'état vu en session garde autoAllowed", async () => {
    const t = setup([server("figma")]);
    t.registry.trust({ source: "user", name: "figma", fingerprint: "empreinte-figma" });
    await t.list.execute();
    t.list.observe([{ name: "figma", status: "failed", source: "user" }]);
    expect(autoAllowedOf(t.publisher.ofKind("ConnectorsListed")[0]!.listing)).toEqual([
      ["figma", true],
    ]);
  });
});
