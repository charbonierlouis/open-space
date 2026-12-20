import { describe, expect, it, vi } from "vitest";
import {
  CONNECTOR_LOGIN_COOLDOWN_MS,
  CONNECTOR_LOGIN_TERMINAL_MAX_MS,
} from "../domain/connectors/login-throttle";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import { FakeClock } from "../testing/fake-clock";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeConnectorLogin,
} from "../testing/fake-claude-connector-ports";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { ListConnectors } from "./list-connectors";
import { CONNECTOR_LOGIN_REFRESH_DELAY_MS, LoginConnector } from "./login-connector";
import { ClaudeConnectorLoginError } from "./ports/claude-connector-login";

const server = (name: string, over: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name,
  status: "needs-auth",
  source: "user",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  ...over,
});

async function setup(servers: RawMcpServer[]) {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = servers;
  const publisher = new RecordingEventPublisher();
  const logger = new FakeLogger();
  const list = new ListConnectors({ catalog, publisher, logger });
  await list.execute();
  const login = new FakeClaudeConnectorLogin();
  const clock = new FakeClock(1_000);
  const scheduler = new ManualScheduler();
  const connect = new LoginConnector({ list, login, clock, scheduler, logger });
  return { catalog, publisher, logger, list, login, clock, scheduler, connect };
}

describe("LoginConnector : « Se connecter » ouvre `claude mcp login` dans un vrai terminal (D6)", () => {
  it("nom absent de la dernière liste : unknown_connector, aucun processus", async () => {
    const t = await setup([server("figma")]);
    expect(await t.connect.execute("autre")).toEqual({
      type: "connector.login_failed",
      name: "autre",
      reason: "unknown_connector",
    });
    expect(t.login.started).toHaveLength(0);
  });

  it("état qui ne permet pas la connexion : not_loginable, aucun processus", async () => {
    const t = await setup([
      server("ok", { status: "connected" }),
      server("local", { transport: "stdio", url: undefined, command: "npx", status: "failed" }),
    ]);
    expect(await t.connect.execute("ok")).toMatchObject({ reason: "not_loginable" });
    expect(await t.connect.execute("local")).toMatchObject({ reason: "not_loginable" });
    expect(t.login.started).toHaveLength(0);
  });

  it("serveur HTTP à authentifier : terminal ouvert avec le nom exact", async () => {
    const t = await setup([server("figma")]);
    expect(await t.connect.execute("figma")).toEqual({
      type: "connector.login_started",
      name: "figma",
    });
    expect(t.login.started).toEqual(["figma"]);
  });

  it("connecteur claude.ai à authentifier : permis", async () => {
    const t = await setup([
      server("claude.ai Figma", { source: "claudeai", transport: "claudeai-proxy" }),
    ]);
    expect(await t.connect.execute("claude.ai Figma")).toMatchObject({
      type: "connector.login_started",
    });
    expect(t.login.started).toEqual(["claude.ai Figma"]);
  });

  it("un nom que le terminal ne peut pas porter sans risque (guillemet, `$`, accent grave) : failed", async () => {
    const t = await setup([
      server('a"b'),
      server("a$b"),
      server("a`b"),
      server("-x"),
      server("a\\b"),
    ]);
    for (const name of ['a"b', "a$b", "a`b", "-x", "a\\b"]) {
      expect(await t.connect.execute(name)).toMatchObject({ reason: "failed" });
    }
    expect(t.login.started).toHaveLength(0);
  });

  it("anti-rafale par nom : une demande répétée de près ne rouvre pas de terminal", async () => {
    const t = await setup([server("figma"), server("autre")]);
    await t.connect.execute("figma");
    t.clock.advance(1_000);
    expect(await t.connect.execute("figma")).toEqual({
      type: "connector.login_started",
      name: "figma",
    });
    expect(t.login.started).toEqual(["figma"]);
    t.clock.advance(CONNECTOR_LOGIN_COOLDOWN_MS);
    await t.connect.execute("figma");
    expect(t.login.started).toEqual(["figma", "figma"]);
  });

  it("plafond global : un autre connecteur n'ouvre pas un second terminal tant que le premier est ouvert", async () => {
    const t = await setup([server("figma"), server("autre")]);
    let close!: () => void;
    t.login.closed = new Promise<void>((resolve) => (close = resolve));
    await t.connect.execute("figma");
    expect(await t.connect.execute("autre")).toEqual({
      type: "connector.login_failed",
      name: "autre",
      reason: "failed",
    });
    expect(t.login.started).toEqual(["figma"]);
    close();
    await vi.waitFor(async () => {
      t.clock.advance(1);
      expect(await t.connect.execute("autre")).toMatchObject({ type: "connector.login_started" });
    });
    expect(t.login.started).toEqual(["figma", "autre"]);
  });

  it("plafond global sans signal de fermeture : levé après le délai maximal du terminal", async () => {
    const t = await setup([server("figma"), server("autre")]);
    await t.connect.execute("figma");
    expect(await t.connect.execute("autre")).toMatchObject({ reason: "failed" });
    t.clock.advance(CONNECTOR_LOGIN_TERMINAL_MAX_MS);
    expect(await t.connect.execute("autre")).toMatchObject({ type: "connector.login_started" });
    expect(t.login.started).toEqual(["figma", "autre"]);
  });

  it("lancement du terminal en échec : seul le nom de l'erreur est journalisé, jamais son message", async () => {
    const t = await setup([server("figma")]);
    t.login.error = new Error("terminal SUPER-SECRET-VALUE-123");
    expect(await t.connect.execute("figma")).toMatchObject({ reason: "failed" });
    expect(t.logger.errors.join("\n")).toContain("Error");
    expect(t.logger.errors.join("\n")).not.toContain("SUPER-SECRET-VALUE-123");
    expect(t.logger.causes.every((cause) => cause === undefined)).toBe(true);
  });

  it("erreurs du lancement : raison énumérée ; le lancement échoué ne bloque pas la reprise", async () => {
    const t = await setup([server("figma")]);
    t.login.error = new ClaudeConnectorLoginError("binary_not_found");
    expect(await t.connect.execute("figma")).toMatchObject({ reason: "binary_not_found" });
    t.login.error = new ClaudeConnectorLoginError("no_terminal");
    expect(await t.connect.execute("figma")).toMatchObject({ reason: "no_terminal" });
    t.login.error = new Error("détail");
    expect(await t.connect.execute("figma")).toMatchObject({ reason: "failed" });
    t.login.error = undefined;
    expect(await t.connect.execute("figma")).toMatchObject({ type: "connector.login_started" });
  });

  it("à la fermeture du terminal, la liste est relue et diffusée", async () => {
    const t = await setup([server("figma")]);
    let close!: () => void;
    t.login.closed = new Promise<void>((resolve) => (close = resolve));
    await t.connect.execute("figma");
    t.catalog.servers = [server("figma", { status: "connected" })];
    close();
    await vi.waitFor(() => expect(t.publisher.ofKind("ConnectorsListed")).toHaveLength(1));
    expect(t.list.find("figma")).toMatchObject({ status: "connected" });
  });

  it("sans signal de fermeture : la liste est relue après un délai, une seule fois", async () => {
    const t = await setup([server("figma")]);
    await t.connect.execute("figma");
    expect(t.scheduler.pendingDelays).toEqual([CONNECTOR_LOGIN_REFRESH_DELAY_MS]);
    t.catalog.servers = [server("figma", { status: "connected" })];
    t.scheduler.fireAll();
    await vi.waitFor(() => expect(t.list.find("figma")).toMatchObject({ status: "connected" }));
    expect(t.catalog.reads).toBe(2);
  });
});
