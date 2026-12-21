import { describe, expect, it, vi } from "vitest";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import { FakeClaudeConnectorCatalog } from "../testing/fake-claude-connector-ports";
import { FakeConnectorTrustRegistry } from "../testing/fake-connector-trust-registry";
import { FakeLogger } from "../testing/fake-logger";
import { FakeLocalConsent } from "../testing/fake-tool-ports";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { MAX_PENDING_CONNECTOR_REQUESTS } from "./add-connector";
import { ListConnectors } from "./list-connectors";
import { TrustConnector } from "./trust-connector";

const ORIGIN = "https://open-space.example";
const server = (name: string, extra: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name,
  status: "connected",
  source: "user",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  fingerprint: `empreinte-${name}`,
  ...extra,
});

async function setup(servers: RawMcpServer[]) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const publisher = new RecordingEventPublisher();
  const logger = new FakeLogger();
  const registry = new FakeConnectorTrustRegistry();
  const list = new ListConnectors({ catalog, publisher, logger, trust: registry });
  await list.execute();
  const consent = new FakeLocalConsent();
  const trust = new TrustConnector({ list, registry, consent, logger });
  return { catalog, publisher, logger, registry, list, consent, trust };
}

const request = (name: string, trusted: boolean) => ({ name, trusted, origin: ORIGIN });

const lastListing = (t: Awaited<ReturnType<typeof setup>>) => {
  const events = t.publisher.ofKind("ConnectorsListed");
  const listing = events[events.length - 1]?.listing;
  if (listing?.state !== "ok") throw new Error("liste attendue");
  return listing.connectors;
};

describe("TrustConnector : autorisation automatique d'un connecteur (#297)", () => {
  it("nom absent de la dernière liste : not_found, aucune invite", async () => {
    const t = await setup([server("figma")]);
    expect(await t.trust.execute(request("autre", true))).toEqual({
      type: "connector.trust_failed",
      name: "autre",
      reason: "not_found",
    });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("connecteur géré : not_allowed, aucune invite, rien d'écrit", async () => {
    const t = await setup([server("compta", { source: "managed" })]);
    expect(await t.trust.execute(request("compta", true))).toMatchObject({
      reason: "not_allowed",
    });
    expect(t.consent.asked).toHaveLength(0);
    expect(t.registry.list()).toHaveLength(0);
  });

  it("sans empreinte exploitable : not_allowed", async () => {
    const t = await setup([server("figma", { fingerprint: undefined })]);
    expect(await t.trust.execute(request("figma", true))).toMatchObject({ reason: "not_allowed" });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("sans terminal ni fenêtre pour l'accord : consent_refused", async () => {
    const t = await setup([server("figma")]);
    t.consent.interactive = false;
    expect(await t.trust.execute(request("figma", true))).toMatchObject({
      reason: "consent_refused",
    });
    expect(t.registry.list()).toHaveLength(0);
  });

  it("accord accepté : l'invite cite nom, source et le fait que les agents n'auront plus à demander ; autoAllowed passe à true dans la liste diffusée", async () => {
    const t = await setup([server("figma"), server("autre")]);
    const pending = t.trust.execute(request("figma", true));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    const prompt = t.consent.asked[0]!;
    const text = [prompt.title, ...prompt.lines, ...prompt.warnings].join("\n");
    expect(text).toContain("figma");
    expect(text).toContain("user");
    expect(text).toContain(ORIGIN);
    expect(text).toMatch(/sans demander/);
    expect(prompt.collects).toBe("none");
    t.consent.answer({ approved: true });
    expect(await pending).toEqual({ type: "connector.trusted", name: "figma", trusted: true });
    expect(t.registry.list()).toEqual([
      { source: "user", name: "figma", fingerprint: "empreinte-figma" },
    ]);
    expect(lastListing(t).map((c) => [c.name, c.autoAllowed])).toEqual([
      ["autre", false],
      ["figma", true],
    ]);
  });

  it("refus ou délai : consent_refused, rien ne change, aucune diffusion", async () => {
    const t = await setup([server("figma")]);
    for (const decision of [{ approved: false }, { approved: false, reason: "timeout" }] as const) {
      const pending = t.trust.execute(request("figma", true));
      await vi.waitFor(() => expect(t.consent.asked.length).toBeGreaterThan(0));
      t.consent.answer(decision);
      expect(await pending).toEqual({
        type: "connector.trust_failed",
        name: "figma",
        reason: "consent_refused",
      });
      t.consent.asked.length = 0;
    }
    expect(t.registry.list()).toHaveLength(0);
    expect(t.publisher.ofKind("ConnectorsListed")).toHaveLength(0);
  });

  it("invite impossible à afficher (erreur du terminal) : consent_refused", async () => {
    const t = await setup([server("figma")]);
    const pending = t.trust.execute(request("figma", true));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.fail(new Error("terminal fermé"));
    expect(await pending).toMatchObject({ reason: "consent_refused" });
  });

  it("configuration modifiée pendant l'accord : not_found, rien d'autorisé", async () => {
    const t = await setup([server("figma")]);
    const pending = t.trust.execute(request("figma", true));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.catalog.servers = [server("figma", { fingerprint: "autre-empreinte" })];
    await t.list.execute({ refresh: true });
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ reason: "not_found" });
    expect(t.registry.list()).toHaveLength(0);
  });

  it("écriture du registre impossible : failed, le détail n'est pas journalisé", async () => {
    const t = await setup([server("figma")]);
    t.registry.trust = () => {
      throw new Error("EACCES secret-du-disque");
    };
    const pending = t.trust.execute(request("figma", true));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ reason: "failed" });
    expect(JSON.stringify(t.logger)).not.toContain("secret-du-disque");
  });

  it("désactivation : aucun accord, l'entrée est effacée, autoAllowed repasse à false", async () => {
    const t = await setup([server("figma")]);
    t.registry.trust({ source: "user", name: "figma", fingerprint: "empreinte-figma" });
    expect(await t.trust.execute(request("figma", false))).toEqual({
      type: "connector.trusted",
      name: "figma",
      trusted: false,
    });
    expect(t.consent.asked).toHaveLength(0);
    expect(t.registry.list()).toHaveLength(0);
    expect(lastListing(t)[0]?.autoAllowed).toBe(false);
  });

  it("désactivation d'un connecteur déjà non autorisé : succès idempotent, sans accord", async () => {
    const t = await setup([server("figma")]);
    expect(await t.trust.execute(request("figma", false))).toMatchObject({ trusted: false });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("désactivation sans terminal interactif : fonctionne (aucun accord requis)", async () => {
    const t = await setup([server("figma")]);
    t.registry.trust({ source: "user", name: "figma", fingerprint: "empreinte-figma" });
    t.consent.interactive = false;
    expect(await t.trust.execute(request("figma", false))).toMatchObject({
      type: "connector.trusted",
    });
  });

  it("un connecteur claude.ai peut être autorisé (source claudeai citée dans l'invite)", async () => {
    const t = await setup([
      server("claude.ai Figma", {
        source: "claudeai",
        transport: "claudeai-proxy",
        fingerprint: "f",
      }),
    ]);
    const pending = t.trust.execute(request("claude.ai Figma", true));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    expect(t.consent.asked[0]!.lines.join("\n")).toContain("claudeai");
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ type: "connector.trusted", trusted: true });
    expect(t.registry.list()[0]).toMatchObject({ source: "claudeai", name: "claude.ai Figma" });
  });

  it("demandes simultanées bornées : la suivante est refusée tout de suite (failed)", async () => {
    const t = await setup([server("a")]);
    const waiting = Array.from({ length: MAX_PENDING_CONNECTOR_REQUESTS }, () =>
      t.trust.execute(request("a", true)),
    );
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(MAX_PENDING_CONNECTOR_REQUESTS));
    expect(await t.trust.execute(request("a", true))).toMatchObject({ reason: "failed" });
    t.trust.abort();
    await Promise.all(waiting);
  });
});
