import { describe, expect, it, vi } from "vitest";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import { FakeClock } from "../testing/fake-clock";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeMcpCli,
} from "../testing/fake-claude-connector-ports";
import { FakeLogger } from "../testing/fake-logger";
import { FakeLocalConsent, FakeProgramResolver } from "../testing/fake-tool-ports";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { AddConnector, MAX_PENDING_CONNECTOR_REQUESTS } from "./add-connector";
import { ListConnectors } from "./list-connectors";
import { ClaudeMcpCliError } from "./ports/claude-mcp-cli";

const ORIGIN = "https://open-space.example";
const remote = { name: "figma", transport: "http", url: "https://mcp.figma.com/mcp" };
const stdio = { name: "github", transport: "stdio", command: "npx -y @acme/github-mcp@1.0.0" };

async function setup(servers: RawMcpServer[] = []) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const publisher = new RecordingEventPublisher();
  const logger = new FakeLogger();
  const list = new ListConnectors({ catalog, publisher, logger });
  await list.execute();
  const consent = new FakeLocalConsent();
  const cli = new FakeClaudeMcpCli();
  const resolver = new FakeProgramResolver({ npx: "/usr/bin/npx" });
  const add = new AddConnector({ list, cli, consent, resolver, logger });
  return { catalog, publisher, logger, list, consent, cli, resolver, add, clock: new FakeClock() };
}

const request = (draft: unknown, requestId = "r1") => ({ requestId, draft, origin: ORIGIN });

describe("AddConnector : ajout à Claude Code après accord LOCAL (D4)", () => {
  it("brouillon invalide : invalid_connector, aucune invite, aucun appel à la CLI", async () => {
    const t = await setup();
    const result = await t.add.execute(
      request({ name: "x", transport: "stdio", command: "npx a; rm -rf /" }),
    );
    expect(result).toEqual({
      type: "connector.add_failed",
      requestId: "r1",
      reason: "invalid_connector",
    });
    expect(t.consent.asked).toHaveLength(0);
    expect(t.cli.added).toHaveLength(0);
  });

  it("forme inattendue (non fiable) : invalid_connector", async () => {
    const t = await setup();
    for (const draft of [null, "x", 3, [], {}, { name: 1, transport: "http" }]) {
      expect(await t.add.execute(request(draft))).toMatchObject({ reason: "invalid_connector" });
    }
  });

  it("programme introuvable dans le PATH : invalid_connector, aucune invite", async () => {
    const t = await setup();
    expect(await t.add.execute(request({ ...stdio, command: "uvx un-serveur" }))).toMatchObject({
      reason: "invalid_connector",
    });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("nom déjà présent dans Claude Code : already_exists, aucune invite", async () => {
    const t = await setup([
      {
        name: "figma",
        status: "connected",
        source: "user",
        transport: "http",
        url: "https://a.example/",
      },
    ]);
    expect(await t.add.execute(request(remote))).toEqual({
      type: "connector.add_failed",
      requestId: "r1",
      reason: "already_exists",
    });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("sans terminal ni fenêtre pour l'accord : no_local_approval", async () => {
    const t = await setup();
    t.consent.interactive = false;
    expect(await t.add.execute(request(remote))).toMatchObject({ reason: "no_local_approval" });
    expect(t.cli.added).toHaveLength(0);
  });

  it("accord local : la CLI reçoit la configuration, puis la liste est relue et diffusée", async () => {
    const t = await setup();
    t.cli.onAdd = () => {
      t.catalog.servers = [
        { name: "figma", status: "needs-auth", source: "user", transport: "http", url: remote.url },
      ];
    };
    const pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    expect(t.consent.asked[0]!.lines.join("\n")).toContain(ORIGIN);
    expect(t.consent.asked[0]!.collects).toBe("access_key");
    t.consent.answer({ approved: true });
    expect(await pending).toEqual({ type: "connector.added", requestId: "r1", name: "figma" });
    expect(t.cli.added).toEqual([
      { name: "figma", configuration: { type: "http", url: "https://mcp.figma.com/mcp" } },
    ]);
    expect(t.list.find("figma")).toMatchObject({ status: "needs_auth" });
    expect(t.publisher.ofKind("ConnectorsListed")).toHaveLength(1);
  });

  it("saisie locale en échec : seul le nom de l'erreur est journalisé, jamais son message", async () => {
    const t = await setup();
    const pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.fail(new Error("terminal SUPER-SECRET-VALUE-123"));
    expect(await pending).toMatchObject({ reason: "failed" });
    expect(t.logger.errors.join("\n")).toContain("Error");
    expect(t.logger.errors.join("\n")).not.toContain("SUPER-SECRET-VALUE-123");
    expect(t.logger.causes.every((cause) => cause === undefined)).toBe(true);
  });

  it("commande locale : configuration avec le programme nu et les arguments", async () => {
    const t = await setup();
    const pending = t.add.execute(request(stdio));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    expect(t.consent.asked[0]!.collects).toBe("environment");
    expect(t.consent.asked[0]!.lines.join("\n")).toContain("/usr/bin/npx");
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ type: "connector.added", name: "github" });
    expect(t.cli.added[0]!.configuration).toEqual({
      type: "stdio",
      command: "npx",
      args: ["-y", "@acme/github-mcp@1.0.0"],
    });
  });

  it("clé saisie sur l'ordinateur : passée à la CLI, jamais journalisée ni rendue", async () => {
    const t = await setup();
    const pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer SECRET-VALUE" } },
    });
    const result = await pending;
    expect(t.cli.added[0]!.configuration).toEqual({
      type: "http",
      url: remote.url,
      headers: { Authorization: "Bearer SECRET-VALUE" },
    });
    expect(JSON.stringify(result)).not.toContain("SECRET-VALUE");
    expect(JSON.stringify([t.logger.infos, t.logger.errors])).not.toContain("SECRET-VALUE");
    expect(JSON.stringify(t.publisher.events)).not.toContain("SECRET-VALUE");
  });

  it("refus sur l'ordinateur : declined ; délai : timeout ; la CLI n'est pas appelée", async () => {
    const t = await setup();
    let pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: false });
    expect(await pending).toMatchObject({ reason: "declined" });
    pending = t.add.execute(request(remote, "r2"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(2));
    t.consent.answer({ approved: false, reason: "timeout" });
    expect(await pending).toMatchObject({ requestId: "r2", reason: "timeout" });
    expect(t.cli.added).toHaveLength(0);
  });

  it("la saisie locale échoue (terminal fermé) : failed, cause au journal", async () => {
    const t = await setup();
    const pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.fail(new Error("tty fermé"));
    expect(await pending).toMatchObject({ reason: "failed" });
    expect(t.logger.errors).toHaveLength(1);
  });

  it("erreurs de la CLI : raison énumérée, jamais le texte", async () => {
    for (const reason of ["binary_not_found", "already_exists", "timeout", "failed"] as const) {
      const t = await setup();
      t.cli.addError = new ClaudeMcpCliError(reason);
      const pending = t.add.execute(request(remote));
      await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
      t.consent.answer({ approved: true });
      expect(await pending).toEqual({ type: "connector.add_failed", requestId: "r1", reason });
    }
    const t = await setup();
    t.cli.addError = new Error("sk-ant-secret dans un message");
    const pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ reason: "failed" });
    expect(JSON.stringify(t.logger.infos)).not.toContain("sk-ant");
  });

  it("une même demande en double pendant l'invite partage la réponse locale (une seule invite)", async () => {
    const t = await setup();
    const first = t.add.execute(request(remote, "r1"));
    const second = t.add.execute(request(remote, "r2"));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.consent.answer({ approved: true });
    expect(await first).toMatchObject({ type: "connector.added", requestId: "r1" });
    expect(await second).toMatchObject({ type: "connector.added", requestId: "r2" });
    expect(t.cli.added).toHaveLength(1);
    expect(t.consent.asked).toHaveLength(1);
  });

  it("file bornée : au-delà de la limite, failed sans invite supplémentaire", async () => {
    const t = await setup();
    const pending = Array.from({ length: MAX_PENDING_CONNECTOR_REQUESTS }, (_, i) =>
      t.add.execute(request({ ...remote, name: `srv-${i}` }, `r${i}`)),
    );
    const extra = await t.add.execute(request({ ...remote, name: "trop" }, "rx"));
    expect(extra).toMatchObject({ requestId: "rx", reason: "failed" });
    t.add.abort();
    await Promise.all(pending);
  });

  it("arrêt du bridge : la demande affichée est refusée", async () => {
    const t = await setup();
    const pending = t.add.execute(request(remote));
    await vi.waitFor(() => expect(t.consent.asked).toHaveLength(1));
    t.add.abort();
    expect(await pending).toMatchObject({ reason: "declined" });
  });
});
