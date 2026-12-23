import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import { FakeBrowserDriver, FakeBrowserLocator } from "../../testing/fake-browser-ports";
import { FakeClock } from "../../testing/fake-clock";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const captured: Options[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-browser-")));
  mkdirSync(path.join(root, "projet"));
  captured.length = 0;
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

/** Session qui ne se termine pas d'elle-même : la tâche reste en cours. */
const queryFn: QueryFn = (params) => {
  captured.push(params.options ?? {});
  async function* gen() {
    await new Promise<void>(() => {});
    yield undefined as unknown as SDKMessage;
  }
  return Object.assign(gen(), { close: () => {} }) as unknown as Query;
};

async function start(
  locator = new FakeBrowserLocator(null),
  driver = new FakeBrowserDriver(),
  log: (line: string) => void = () => {},
  clock?: FakeClock,
): Promise<BridgeServer> {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn, log, browser: { locator, driver }, ...(clock ? { clock } : {}) },
  );
  return server;
}

async function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages).toHaveLength(3));
  messages.length = 0;
  return { ws, messages, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}

const BROWSER = { kind: "browser", id: "browser", name: "Navigateur" };
const assign = (over: Record<string, unknown> = {}) => ({
  type: "task.assign",
  taskId: "t1",
  attemptId: "att-1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "x",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "go",
  ...over,
});

describe("navigateur piloté via WebSocket (#120)", () => {
  it("browser.watch : browser.state idle à l'émetteur seul, rien aux autres connexions", async () => {
    const s = await start();
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.send({ type: "browser.watch", agentId: "a1" });
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({ type: "browser.state", agentId: "a1", state: "idle" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(b.messages).toEqual([]);
  });

  it("au plus quatre agents regardés par connexion ; la fermeture de la connexion rend les places", async () => {
    const s = await start();
    const a = await connect(s.port);
    for (const agent of ["a1", "a2", "a3", "a4"]) a.send({ type: "browser.watch", agentId: agent });
    await vi.waitFor(() => expect(a.messages).toHaveLength(4));
    a.send({ type: "browser.watch", agentId: "a5" });
    await vi.waitFor(() => expect(a.messages).toHaveLength(5));
    expect(a.messages[4]).toMatchObject({ type: "error", agentId: "a5" });

    // Une autre connexion a sa propre liste.
    const b = await connect(s.port);
    b.send({ type: "browser.watch", agentId: "a5" });
    await vi.waitFor(() => expect(b.messages).toHaveLength(1));
    expect(b.messages[0]).toMatchObject({ type: "browser.state", agentId: "a5" });
  });

  it.each(["browser.takeover", "browser.resume"])(
    "%s sans navigateur approprié : error avec l'agent",
    async (type) => {
      const s = await start();
      const a = await connect(s.port);
      a.send({ type, agentId: "a1" });
      await vi.waitFor(() => expect(a.messages).toHaveLength(1));
      expect(a.messages[0]).toMatchObject({ type: "error", agentId: "a1" });
      expect((a.messages[0] as { message: string }).message).not.toMatch(/bientôt disponible/);
    },
  );

  it("browser.stop sans navigateur : error avec l'agent", async () => {
    const s = await start();
    const a = await connect(s.port);
    a.send({ type: "browser.stop", agentId: "a1" });
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toMatchObject({ type: "error", agentId: "a1" });
  });

  it("commande browser.* mal formée : error, aucune action", async () => {
    const s = await start();
    const a = await connect(s.port);
    a.send({ type: "browser.watch" });
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toMatchObject({ type: "error" });
  });

  it(
    "task.assign avec le navigateur relié : serveur du navigateur chargé, browser.state diffusé à l'arrêt",
    { timeout: 15_000 },
    async () => {
      const s = await start(new FakeBrowserLocator("/usr/bin/chromium"));
      const a = await connect(s.port);
      const b = await connect(s.port);
      a.send(assign({ tools: [BROWSER], browser: { allowedDomains: ["example.com"] } }));
      await vi.waitFor(() => expect(captured).toHaveLength(1));
      expect(Object.keys(captured[0]!.mcpServers ?? {})).toEqual([
        "open_space_browser",
        "open_space_questions",
        "open_space_deliverables",
      ]);
      // task.started voyage par le socket : il peut arriver après la capture des options.
      await vi.waitFor(() =>
        expect(a.messages.find((m) => m.type === "task.started")).toBeDefined(),
      );
      expect(a.messages.find((m) => m.type === "task.started")).not.toHaveProperty(
        "unavailableTools",
      );

      // « Arrêter » est diffusé à toutes les connexions.
      a.send({ type: "browser.stop", agentId: "a1" });
      await vi.waitFor(() =>
        expect(b.messages.filter((m) => m.type === "browser.state")).toEqual([
          expect.objectContaining({ agentId: "a1", taskId: "t1", state: "stopped" }),
        ]),
      );
    },
  );

  it("task.assign avec une politique de domaines mal formée : error avec le taskId, aucune session", async () => {
    const s = await start(new FakeBrowserLocator("/usr/bin/chromium"));
    const a = await connect(s.port);
    a.send(assign({ tools: [BROWSER], browser: { allowedDomains: ["https://x.test"] } }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toMatchObject({ type: "error", taskId: "t1" });
    expect(captured).toHaveLength(0);
  });

  it("tool.link du navigateur sans terminal : awaiting_local_approval, jamais d'installation", async () => {
    const s = await start();
    const a = await connect(s.port);
    a.send({ type: "tool.link", tool: BROWSER });
    await vi.waitFor(() => expect(a.messages.length).toBeGreaterThan(0));
    expect(a.messages[0]).toMatchObject({ type: "tool.status", toolId: "browser" });
  });

  it("aucun message browser.* n'est relayé hors de la connexion locale : browser.frame n'est jamais émis sans spectateur", async () => {
    const s = await start(new FakeBrowserLocator("/usr/bin/chromium"));
    const a = await connect(s.port);
    a.send(assign({ tools: [BROWSER] }));
    await vi.waitFor(() => expect(captured).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(a.messages.filter((m) => m.type === "browser.frame")).toEqual([]);
  });

  describe("flux d'images (#170)", { timeout: 15_000 }, () => {
    /** Appelle un outil du navigateur comme le ferait l'agent (serveur MCP en processus). */
    const callTool = async (name: string, input: Record<string, unknown>) => {
      const mcp = captured.at(-1)!.mcpServers!.open_space_browser as unknown as {
        instance: {
          _registeredTools: Record<
            string,
            { handler: (input: unknown, extra: unknown) => Promise<unknown> }
          >;
        };
      };
      return mcp.instance._registeredTools[name]!.handler(input, {});
    };
    const frames = (messages: BridgeEvent[]) => messages.filter((m) => m.type === "browser.frame");

    async function watched() {
      const driver = new FakeBrowserDriver();
      const lines: string[] = [];
      // Horloge de test : la cadence (125 ms) se franchit en l'avançant, sans attente réelle.
      const clock = new FakeClock(1_000);
      const s = await start(
        new FakeBrowserLocator("/usr/bin/chromium"),
        driver,
        (l) => lines.push(l),
        clock,
      );
      const a = await connect(s.port);
      const b = await connect(s.port);
      a.send(assign({ tools: [BROWSER] }));
      await vi.waitFor(() => expect(captured).toHaveLength(1), { timeout: 3_000 });
      await callTool("navigate", { url: "https://example.com/a" });
      a.messages.length = 0;
      b.messages.length = 0;
      return { driver, lines, a, b, clock };
    }

    it("n'envoie browser.frame qu'à la connexion qui regarde, jamais au journal", async () => {
      const { driver, lines, a, b, clock } = await watched();
      const page = driver.pages[0]!;
      expect(page.framesRunning).toBe(false);

      b.send({ type: "browser.watch", agentId: "a1" });
      await vi.waitFor(() => expect(frames(b.messages)).toHaveLength(1), { timeout: 3_000 });
      expect(frames(b.messages)[0]).toMatchObject({
        type: "browser.frame",
        agentId: "a1",
        taskId: "t1",
        data: "SU1BR0U=",
        url: "https://example.com/a",
      });
      expect(page.framesRunning).toBe(true);

      clock.advance(150);
      page.emitFrame({ data: "TkVXLUZSQU1F" });
      await vi.waitFor(() => expect(frames(b.messages)).toHaveLength(2), { timeout: 3_000 });
      expect(frames(a.messages)).toEqual([]);
      expect(lines.join("\n")).not.toContain("TkVXLUZSQU1F");
      expect(lines.join("\n")).not.toContain("SU1BR0U=");
    });

    it("browser.unwatch puis la fermeture de la connexion arrêtent la capture", async () => {
      const { driver, a, b } = await watched();
      const page = driver.pages[0]!;
      a.send({ type: "browser.watch", agentId: "a1" });
      b.send({ type: "browser.watch", agentId: "a1" });
      await vi.waitFor(() => expect(frames(b.messages)).toHaveLength(1), { timeout: 3_000 });
      a.send({ type: "browser.unwatch", agentId: "a1" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(page.framesRunning).toBe(true);
      b.ws.close();
      await vi.waitFor(() => expect(page.framesRunning).toBe(false), { timeout: 3_000 });
    });
  });
});
