import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { composeTaskExecution } from "@/features/organisation/ui/compose-task-execution";
import { composeLiveSessions } from "@/features/agent-sessions/ui/compose-live-sessions";
import { BridgeConnection } from "@/features/bridge-connection/application/bridge-connection";
import { FakeBridgeTransport } from "../testing/fake-bridge-transport";
import { FakeClock } from "../testing/fake-clock";
import { flush } from "../testing/flush";
import { FixedRandom } from "../testing/fixed-random";
import { ManualScheduler } from "../testing/manual-scheduler";
import { assignmentFixture } from "../testing/organisation-fixtures";

// Tests d'acceptation de la composition (#56) : la vraie connexion (`BridgeConnection`) sur un faux
// transport, les vrais adapters anti-corruption et les vrais cas d'usage, sans socket ni serveur.

const URL = "ws://bridge.test:4317";
const HELLO = {
  type: "hello",
  protocolVersion: PROTOCOL_VERSION,
  bridgeVersion: "1.0.0",
  launchMode: "cli",
} as const;
const SNAPSHOT = {
  type: "bridge.snapshot",
  capacity: 3,
  running: [] as unknown[],
  finished: [] as unknown[],
};

function computer() {
  const transport = new FakeBridgeTransport();
  const scheduler = new ManualScheduler();
  const connection = new BridgeConnection({
    transport,
    scheduler,
    clock: new FakeClock(),
    random: new FixedRandom(1),
  });
  const connect = () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
  };
  /** Messages `Forward` envoyés au bridge sur la connexion courante. */
  const forwarded = () =>
    transport.last.sent.flatMap((command) => (command.type === "Forward" ? [command.message] : []));
  return { transport, scheduler, connection, connect, forwarded };
}

describe("travail en direct : connexion, activité et permissions (faux transport)", () => {
  it("l'activité de chaque agent suit les messages du bridge, puis se vide à la déconnexion", () => {
    const pc = computer();
    const live = composeLiveSessions(pc.connection.channel, new FakeClock(5_000));
    live.sessions.start();
    pc.connect();

    pc.transport.last.receiveMessage({
      type: "agent.status",
      agentId: "ada",
      activity: "reading",
      detail: "Lit : a.ts",
      taskId: "t1",
    });
    pc.transport.last.receiveMessage({
      type: "agent.status",
      agentId: "grace",
      activity: "thinking",
      taskId: "t2",
    });
    expect(live.sessions.getState().activities.ada).toMatchObject({
      activity: "reading",
      detail: "Lit : a.ts",
    });
    expect(live.sessions.getState().activities.grace).toMatchObject({ activity: "thinking" });

    pc.transport.last.serverClose(1006);
    expect(live.sessions.getState().activities).toEqual({});
  });

  it("une demande de permission entre dans la file ; y répondre envoie permission.response et la retire", () => {
    const pc = computer();
    const live = composeLiveSessions(pc.connection.channel, new FakeClock(1_000));
    live.sessions.start();
    pc.connect();

    pc.transport.last.receiveMessage({
      type: "permission.request",
      requestId: "r1",
      agentId: "ada",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Bash",
      title: "Exécuter : ls",
      input: { command: "ls" },
      truncated: false,
      expiresAt: 60_000,
    });
    expect(live.sessions.getState().permissions.map((p) => p.requestId)).toEqual(["r1"]);

    expect(live.answerPermission.execute("r1", { allow: true })).toBe(true);
    expect(pc.forwarded()).toEqual([{ type: "permission.response", requestId: "r1", allow: true }]);
    expect(live.sessions.getState().permissions).toEqual([]);
  });

  it("le rejeu de la même demande à la reconnexion ne la duplique pas", () => {
    const pc = computer();
    const live = composeLiveSessions(pc.connection.channel, new FakeClock(1_000));
    live.sessions.start();
    pc.connect();
    const request = {
      type: "permission.request",
      requestId: "r1",
      agentId: "ada",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Bash",
      title: "Exécuter : ls",
      input: {},
      truncated: false,
      expiresAt: 60_000,
    };
    pc.transport.last.receiveMessage(request);
    pc.transport.last.serverClose(1006);
    expect(live.sessions.getState().permissions).toEqual([]);
    pc.scheduler.advance(pc.scheduler.pendingDelays[0]!);
    pc.transport.last.open();
    pc.transport.last.receive(HELLO);
    pc.transport.last.receiveMessage(SNAPSHOT);
    pc.transport.last.receiveMessage(request);
    pc.transport.last.receiveMessage(request);
    expect(live.sessions.getState().permissions.map((p) => p.requestId)).toEqual(["r1"]);
  });

  it("répondre ou interrompre déconnecté renvoie false et garde la demande", () => {
    const pc = computer();
    const live = composeLiveSessions(pc.connection.channel, new FakeClock(1_000));
    live.sessions.start();
    pc.connect();
    pc.transport.last.receiveMessage({
      type: "permission.request",
      requestId: "r1",
      agentId: "ada",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Bash",
      title: "x",
      input: {},
      truncated: false,
      expiresAt: 60_000,
    });
    pc.connection.stop();
    expect(live.answerPermission.execute("r1", { allow: true })).toBe(false);
    expect(live.interruptAgent.execute("ada")).toBe(false);
  });
});

describe("exécution des tâches : une tâche n'est jamais envoyée deux fois (faux transport, faux serveur)", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Faux serveur local : réserve (retire) les affectations servies, comme `/api/tasks/dispatch`. */
  function server() {
    const assignable = [assignmentFixture("t1")];
    const calls: { path: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const path = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ path, body });
      const json = (data: unknown) =>
        new Response(JSON.stringify(data), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      if (path.endsWith("/api/tasks/dispatch")) return json({ assignments: assignable.splice(0) });
      if (path.endsWith("/api/tasks/reconcile")) return json({ lost: [] });
      if (path.endsWith("/api/bridge-events")) return json({ outcome: "applied" });
      return json({});
    });
    return { assignable, calls };
  }

  function tab() {
    const pc = computer();
    const run = composeTaskExecution(pc.connection.channel, { refresh: async () => undefined });
    run.start();
    return pc;
  }
  const assigns = (pc: ReturnType<typeof computer>) =>
    pc.forwarded().filter((m) => m.type === "task.assign");

  it("le snapshot ouvre la répartition : un seul task.assign part vers le bridge", async () => {
    server();
    const pc = tab();
    pc.connect();
    expect(assigns(pc)).toEqual([]);
    pc.transport.last.receiveMessage(SNAPSHOT);
    await flush(200);
    expect(assigns(pc)).toHaveLength(1);
    expect(assigns(pc)[0]).toMatchObject({ taskId: "t1", attemptId: "attempt-t1" });
  });

  it("deux onglets qui reçoivent tous deux le snapshot : un seul task.assign au total", async () => {
    const srv = server();
    const a = tab();
    const b = tab();
    a.connect();
    b.connect();
    a.transport.last.receiveMessage(SNAPSHOT);
    b.transport.last.receiveMessage(SNAPSHOT);
    await flush(300);
    expect(assigns(a).length + assigns(b).length).toBe(1);
    expect(srv.calls.filter((c) => c.path.endsWith("/api/tasks/dispatch")).length).toBe(2);
  });

  it("reconnexion : le nouveau snapshot réconcilie sans renvoyer la tâche déjà partie", async () => {
    const srv = server();
    const pc = tab();
    pc.connect();
    pc.transport.last.receiveMessage(SNAPSHOT);
    await flush(200);
    pc.transport.last.receiveMessage({
      type: "task.started",
      taskId: "t1",
      agentId: "agent-1",
      attemptId: "attempt-t1",
    });
    await flush(200);
    pc.transport.last.serverClose(1006);
    pc.scheduler.advance(pc.scheduler.pendingDelays[0]!);
    pc.transport.last.open();
    pc.transport.last.receive(HELLO);
    pc.transport.last.receiveMessage({
      ...SNAPSHOT,
      running: [
        { taskId: "t1", agentId: "agent-1", attemptId: "attempt-t1", activity: "thinking" },
      ],
    });
    await flush(300);
    expect(assigns(pc)).toEqual([]);
    const reconciles = srv.calls.filter((c) => c.path.endsWith("/api/tasks/reconcile"));
    expect(reconciles.at(-1)?.body).toEqual({
      alive: [{ taskId: "t1", attemptId: "attempt-t1" }],
    });
    expect(srv.calls.some((c) => c.path.endsWith("/api/bridge-events"))).toBe(true);
  });

  it("StrictMode / Fast Refresh : start → stop → start, puis snapshot : le started est bien relayé à l'API", async () => {
    const srv = server();
    const pc = computer();
    const run = composeTaskExecution(pc.connection.channel, { refresh: async () => undefined });
    run.start()();
    run.start();
    pc.connect();
    pc.transport.last.receiveMessage(SNAPSHOT);
    await flush(200);
    expect(assigns(pc)).toHaveLength(1);
    pc.transport.last.receiveMessage({
      type: "task.started",
      taskId: "t1",
      agentId: "agent-1",
      attemptId: "attempt-t1",
    });
    await flush(200);
    const events = srv.calls.filter((c) => c.path.endsWith("/api/bridge-events"));
    expect(events.map((c) => (c.body as { type: string }).type)).toEqual(["task.started"]);
  });

  it("abonné tardif sur une connexion ancienne : aucun reconcile ni relais rejoué, répartition ouverte", async () => {
    const srv = server();
    srv.assignable.splice(0);
    const pc = computer();
    pc.connect();
    pc.transport.last.receiveMessage({
      ...SNAPSHOT,
      running: [{ taskId: "t0", agentId: "agent-1", attemptId: "attempt-t0" }],
      finished: [
        {
          type: "task.failed",
          taskId: "t9",
          agentId: "agent-1",
          attemptId: "attempt-t9",
          reason: "max_turns",
          message: "trop",
        },
      ],
    });
    srv.assignable.push(assignmentFixture("t1"));
    const run = composeTaskExecution(pc.connection.channel, { refresh: async () => undefined });
    run.start();
    await flush(300);
    expect(srv.calls.filter((c) => c.path.endsWith("/api/tasks/reconcile"))).toEqual([]);
    expect(srv.calls.filter((c) => c.path.endsWith("/api/bridge-events"))).toEqual([]);
    expect(srv.calls.filter((c) => c.path.endsWith("/api/tasks/dispatch"))).toHaveLength(1);
    expect(assigns(pc)).toHaveLength(1);
  });
});
