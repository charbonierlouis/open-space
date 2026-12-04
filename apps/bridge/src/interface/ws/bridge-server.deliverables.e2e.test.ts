import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

/**
 * Parcours bout en bout du bridge (#124) : `task.assign` → session simulée qui écrit une maquette
 * avec `Write` → `task.completed` avec `deliverables` → `deliverable.read` sur le même WebSocket
 * → morceaux qui, réassemblés, redonnent le contenu d'origine.
 */
const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-deliv-e2e-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const usage = {
  input_tokens: 1,
  output_tokens: 2,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

/** Faux SDK : un `Write` réel sur le disque (maquette, secret), puis la fin de la session. */
function writingQuery(files: Record<string, string | Buffer>): QueryFn {
  return (params) => {
    const cwd = String(params.options?.cwd);
    async function* gen() {
      let n = 0;
      for (const [name, content] of Object.entries(files)) {
        const id = `u${n++}`;
        yield {
          type: "assistant",
          message: {
            content: [
              { type: "tool_use", id, name: "Write", input: { file_path: name, content: "…" } },
            ],
          },
        } as unknown as SDKMessage;
        mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
        writeFileSync(path.join(cwd, name), content);
        yield {
          type: "user",
          message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
        } as unknown as SDKMessage;
      }
      yield {
        type: "result",
        subtype: "success",
        is_error: false,
        result: "Maquette prête",
        duration_ms: 5,
        num_turns: 1,
        total_cost_usd: 0.001,
        usage,
      } as unknown as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
}

async function start(queryFn: QueryFn) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn, log: () => {} },
  );
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages.some((m) => m.type === "bridge.hello")).toBe(true));
  messages.length = 0;
  return { ws, messages };
}

const assign = () =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t1",
    attemptId: "att-1",
    agent: {
      id: "a1",
      name: "Designer",
      systemPrompt: "x",
      allowedTools: ["Write"],
      toolApproval: "ask_always",
      model: "",
    },
    workingDirectory: "projet",
    prompt: "Fais une maquette",
  });

type Completed = Extract<BridgeEvent, { type: "task.completed" }>;
type Chunk = Extract<BridgeEvent, { type: "deliverable.chunk" }>;

describe("livrables de bout en bout (task.assign → Write → deliverable.read)", () => {
  it("la maquette écrite par Write est annoncée puis relue en morceaux identiques à l'original", async () => {
    const html = `<!doctype html><html><body>${"<p>Maquette é€ 🙂</p>".repeat(40_000)}</body></html>`;
    const { ws, messages } = await start(writingQuery({ "maquette.html": html }));

    ws.send(assign());
    await vi.waitFor(() => expect(messages.some((m) => m.type === "task.completed")).toBe(true));
    const done = messages.find((m) => m.type === "task.completed") as Completed;
    expect(done.deliverables).toHaveLength(1);
    expect(done.deliverables![0]).toMatchObject({ path: "maquette.html", origin: "created" });
    // Les métadonnées seules circulent : aucun contenu dans la fin de tâche.
    expect(JSON.stringify(done)).not.toContain("Maquette é€");

    ws.send(
      JSON.stringify({
        type: "deliverable.read",
        requestId: "r1",
        workingDirectory: "projet",
        path: done.deliverables![0]!.path,
      }),
    );
    const chunks = () => messages.filter((m): m is Chunk => m.type === "deliverable.chunk");
    await vi.waitFor(() => {
      const all = chunks();
      expect(all.length).toBeGreaterThan(1);
      expect(all.at(-1)!.seq).toBe(all.at(-1)!.total - 1);
    });
    const joined = Buffer.concat(chunks().map((c) => Buffer.from(c.data, "base64")));
    expect(joined.toString("utf8")).toBe(html);
  });

  it("un fichier sensible écrit par Write n'est pas annoncé et sa lecture est refusée", async () => {
    const { ws, messages } = await start(
      writingQuery({ "maquette.html": "<p>ok</p>", ".env": "SECRET=1" }),
    );
    ws.send(assign());
    await vi.waitFor(() => expect(messages.some((m) => m.type === "task.completed")).toBe(true));
    const done = messages.find((m) => m.type === "task.completed") as Completed;
    expect(done.deliverables!.map((d) => d.path)).toEqual(["maquette.html"]);

    ws.send(
      JSON.stringify({
        type: "deliverable.read",
        requestId: "r2",
        workingDirectory: "projet",
        path: ".env",
      }),
    );
    await vi.waitFor(() =>
      expect(messages.some((m) => m.type === "deliverable.failed")).toBe(true),
    );
    expect(messages.find((m) => m.type === "deliverable.failed")).toMatchObject({
      requestId: "r2",
      reason: "sensitive",
    });
    expect(messages.some((m) => m.type === "deliverable.chunk")).toBe(false);
  });
});
