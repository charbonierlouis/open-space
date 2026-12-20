import { describe, expect, it } from "vitest";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import { FakeClaudeConnectorCatalog } from "../testing/fake-claude-connector-ports";
import { FakeLogger } from "../testing/fake-logger";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { ListConnectors } from "./list-connectors";

const server = (over: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name: "figma",
  status: "connected",
  source: "user",
  transport: "http",
  url: "https://mcp.figma.com/mcp",
  ...over,
});

function setup(servers: RawMcpServer[] = [server()]) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const publisher = new RecordingEventPublisher();
  const logger = new FakeLogger();
  const list = new ListConnectors({ catalog, publisher, logger });
  return { catalog, publisher, logger, list };
}

describe("ListConnectors : la liste vient de Claude Code (D1)", () => {
  it("lit le catalogue, filtre sur la source et rend la liste", async () => {
    const { list } = setup([server(), server({ name: "p", source: "project" })]);
    const listing = await list.execute();
    expect(listing).toMatchObject({ state: "ok", truncated: false });
    expect(listing.state === "ok" && listing.connectors.map((c) => c.name)).toEqual(["figma"]);
  });

  it("garde la dernière liste en cache : sans refresh, aucune nouvelle lecture", async () => {
    const { list, catalog } = setup();
    await list.execute();
    await list.execute();
    expect(catalog.reads).toBe(1);
  });

  it("refresh : nouvelle lecture", async () => {
    const { list, catalog } = setup();
    await list.execute();
    catalog.servers = [server({ name: "autre" })];
    const listing = await list.execute({ refresh: true });
    expect(catalog.reads).toBe(2);
    expect(listing.state === "ok" && listing.connectors.map((c) => c.name)).toEqual(["autre"]);
  });

  it("les demandes concurrentes sans refresh partagent une seule lecture", async () => {
    const { list, catalog } = setup();
    catalog.hold();
    const first = list.execute();
    const second = list.execute();
    catalog.open();
    expect(await first).toEqual(await second);
    expect(catalog.reads).toBe(1);
  });

  it("refresh pendant une lecture en cours : une nouvelle lecture suit, la liste n'est pas périmée", async () => {
    const { list, catalog } = setup([server({ name: "avant" })]);
    catalog.hold();
    const first = list.execute();
    // Pendant la lecture, un ajout change le catalogue puis demande un rafraîchissement.
    catalog.servers = [server({ name: "apres" })];
    const refreshed = list.execute({ refresh: true });
    const alsoRefreshed = list.execute({ refresh: true });
    catalog.open();
    await first;
    const listing = await refreshed;
    expect(await alsoRefreshed).toEqual(listing);
    expect(catalog.reads).toBe(2);
    expect(listing.state === "ok" && listing.connectors.map((c) => c.name)).toEqual(["apres"]);
    expect(list.find("apres")).toBeDefined();
  });

  it("lecture impossible : seul le nom de l'erreur est journalisé, jamais son message ni sa cause", async () => {
    const { list, catalog, logger } = setup();
    catalog.failure = new Error("boom SUPER-SECRET-VALUE-123");
    expect(await list.execute()).toEqual({ state: "unavailable" });
    const journal = [...logger.errors, ...logger.infos].join("\n");
    expect(journal).toContain("Error");
    expect(journal).not.toContain("SUPER-SECRET-VALUE-123");
    expect(logger.causes.every((cause) => cause === undefined)).toBe(true);
  });

  it("lecture impossible : `unavailable`, jamais de rejet, la cause va au journal", async () => {
    const { list, catalog, logger } = setup();
    catalog.failure = new Error("boom");
    expect(await list.execute()).toEqual({ state: "unavailable" });
    expect(logger.errors.length + logger.infos.length).toBeGreaterThan(0);
  });

  it("un échec n'est pas mis en cache : la demande suivante relit", async () => {
    const { list, catalog } = setup();
    catalog.failure = new Error("boom");
    await list.execute();
    catalog.failure = undefined;
    expect((await list.execute()).state).toBe("ok");
  });

  it("find rend le connecteur de la DERNIÈRE liste, undefined sans liste ou après un échec", async () => {
    const { list, catalog } = setup();
    expect(list.find("figma")).toBeUndefined();
    await list.execute();
    expect(list.find("figma")).toMatchObject({ name: "figma", scope: "user" });
    expect(list.find("inconnu")).toBeUndefined();
    catalog.failure = new Error("x");
    await list.execute({ refresh: true });
    expect(list.find("figma")).toBeUndefined();
  });

  it("diffuse `ConnectorsListed` quand la liste change, pas à la toute première lecture", async () => {
    const { list, catalog, publisher } = setup();
    await list.execute();
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(0);
    await list.execute({ refresh: true });
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(0);
    catalog.servers = [server({ status: "needs-auth" })];
    await list.execute({ refresh: true });
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(1);
    expect(publisher.ofKind("ConnectorsListed")[0]!.listing).toMatchObject({
      state: "ok",
      connectors: [{ name: "figma", status: "needs_auth" }],
    });
  });

  it("diffuse aussi le passage à `unavailable` puis le retour à `ok`", async () => {
    const { list, catalog, publisher } = setup();
    await list.execute();
    catalog.failure = new Error("x");
    await list.execute({ refresh: true });
    catalog.failure = undefined;
    await list.execute({ refresh: true });
    expect(publisher.ofKind("ConnectorsListed").map((e) => e.listing.state)).toEqual([
      "unavailable",
      "ok",
    ]);
  });

  it("observe : un état vu pendant une session met la liste à jour et la diffuse", async () => {
    const { list, publisher } = setup();
    await list.execute();
    list.observe([server({ status: "failed" })]);
    expect(list.find("figma")).toMatchObject({ status: "failed" });
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(1);
    // Même état : rien de plus.
    list.observe([server({ status: "failed" })]);
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(1);
  });

  it("observe : ignore un serveur absent de la liste et les sources non admises", async () => {
    const { list, publisher } = setup();
    await list.execute();
    list.observe([server({ name: "nouveau" }), server({ source: "project", status: "failed" })]);
    expect(list.find("nouveau")).toBeUndefined();
    expect(list.find("figma")).toMatchObject({ status: "connected" });
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(0);
  });

  it("observe sans liste connue : rien", () => {
    const { list, publisher } = setup();
    list.observe([server({ status: "failed" })]);
    expect(publisher.ofKind("ConnectorsListed")).toHaveLength(0);
  });
});
