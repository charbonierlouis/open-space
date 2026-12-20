import { describe, expect, it, vi } from "vitest";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeMcpCli,
} from "../testing/fake-claude-connector-ports";
import { FakeLogger } from "../testing/fake-logger";
import { FakeLocalConsent } from "../testing/fake-tool-ports";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { ListConnectors } from "./list-connectors";
import { ClaudeMcpCliError } from "./ports/claude-mcp-cli";
import { RemoveConnector } from "./remove-connector";

const ORIGIN = "https://open-space.example";
const user = (name: string, extra: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name,
  status: "connected",
  source: "user",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  ...extra,
});

async function setup(servers: RawMcpServer[]) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const publisher = new RecordingEventPublisher();
  const logger = new FakeLogger();
  const list = new ListConnectors({ catalog, publisher, logger });
  await list.execute();
  const consent = new FakeLocalConsent();
  const cli = new FakeClaudeMcpCli();
  const remove = new RemoveConnector({ list, cli, consent, logger });
  return { catalog, publisher, logger, list, consent, cli, remove };
}

const request = (name: string, requestId = "r1") => ({ requestId, name, origin: ORIGIN });

describe("RemoveConnector : retrait de Claude Code après accord LOCAL (D5)", () => {
  it("nom absent de la dernière liste : unknown_connector, aucune invite, aucun processus", async () => {
    const t = await setup([user("figma")]);
    expect(await t.remove.execute(request("autre"))).toEqual({
      type: "connector.remove_failed",
      requestId: "r1",
      reason: "unknown_connector",
    });
    expect(t.consent.asked).toHaveLength(0);
    expect(t.cli.removed).toHaveLength(0);
  });

  it("sans liste connue : unknown_connector", async () => {
    const t = await setup([user("figma")]);
    t.catalog.failure = new Error("x");
    await t.list.execute({ refresh: true });
    expect(await t.remove.execute(request("figma"))).toMatchObject({
      reason: "unknown_connector",
    });
  });

  it("claude.ai et géré : not_removable, aucun processus", async () => {
    const t = await setup([
      user("claude.ai Figma", { source: "claudeai", transport: "claudeai-proxy" }),
      user("compta", { source: "managed" }),
    ]);
    expect(await t.remove.execute(request("claude.ai Figma"))).toMatchObject({
      reason: "not_removable",
    });
    expect(await t.remove.execute(request("compta"))).toMatchObject({ reason: "not_removable" });
    expect(t.consent.asked).toHaveLength(0);
    expect(t.cli.removed).toHaveLength(0);
  });

  it("un nom qui commencerait une option de la CLI n'est jamais passé : failed", async () => {
    const t = await setup([user("--scope")]);
    expect(await t.remove.execute(request("--scope"))).toMatchObject({ reason: "failed" });
    expect(t.cli.removed).toHaveLength(0);
  });

  it("sans terminal ni fenêtre pour l'accord : no_local_approval", async () => {
    const t = await setup([user("figma")]);
    t.consent.interactive = false;
    expect(await t.remove.execute(request("figma"))).toMatchObject({
      reason: "no_local_approval",
    });
  });

  it("accord local : la CLI retire le nom, la liste est relue et diffusée", async () => {
    const t = await setup([user("figma"), user("autre")]);
    t.cli.onRemove = () => {
      t.catalog.servers = [user("autre")];
    };
    const pending = t.remove.execute(request("figma"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    const prompt = t.consent.asked[0]!;
    expect(prompt.title).toContain("figma");
    expect(prompt.lines.join("\n")).toContain(ORIGIN);
    expect(prompt.collects).toBe("none");
    t.consent.answer({ approved: true });
    expect(await pending).toEqual({ type: "connector.removed", requestId: "r1", name: "figma" });
    expect(t.cli.removed).toEqual(["figma"]);
    expect(t.list.find("figma")).toBeUndefined();
    expect(t.publisher.ofKind("ConnectorsListed")).toHaveLength(1);
  });

  it("« not found » de la CLI compte comme retiré", async () => {
    const t = await setup([user("figma")]);
    t.cli.removeResult = "not_found";
    const pending = t.remove.execute(request("figma"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ type: "connector.removed" });
  });

  it("refus : declined ; délai : timeout ; rien n'est retiré", async () => {
    const t = await setup([user("figma")]);
    let pending = t.remove.execute(request("figma"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: false });
    expect(await pending).toMatchObject({ reason: "declined" });
    pending = t.remove.execute(request("figma", "r2"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(2));
    t.consent.answer({ approved: false, reason: "timeout" });
    expect(await pending).toMatchObject({ reason: "timeout" });
    expect(t.cli.removed).toHaveLength(0);
  });

  it("erreurs de la CLI : raison énumérée seulement", async () => {
    for (const reason of ["binary_not_found", "timeout", "failed"] as const) {
      const t = await setup([user("figma")]);
      t.cli.removeError = new ClaudeMcpCliError(reason);
      const pending = t.remove.execute(request("figma"));
      await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
      t.consent.answer({ approved: true });
      expect(await pending).toEqual({ type: "connector.remove_failed", requestId: "r1", reason });
    }
    const t = await setup([user("figma")]);
    t.cli.removeError = new Error("détail interne");
    const pending = t.remove.execute(request("figma"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ reason: "failed" });
  });

  it("saisie locale en échec : seul le nom de l'erreur est journalisé, jamais son message", async () => {
    const t = await setup([user("figma")]);
    const pending = t.remove.execute(request("figma"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.fail(new Error("terminal SUPER-SECRET-VALUE-123"));
    expect(await pending).toMatchObject({ reason: "failed" });
    expect(t.logger.errors.join("\n")).toContain("Error");
    expect(t.logger.errors.join("\n")).not.toContain("SUPER-SECRET-VALUE-123");
    expect(t.logger.causes.every((cause) => cause === undefined)).toBe(true);
  });

  it("arrêt du bridge : la demande affichée est refusée", async () => {
    const t = await setup([user("figma")]);
    const pending = t.remove.execute(request("figma"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.remove.abort();
    expect(await pending).toMatchObject({ reason: "declined" });
  });
});
