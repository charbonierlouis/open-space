import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { FakeClock } from "../../../../testing/fake-clock";
import { createHttpWorld } from "./testing/http-world";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import type { Task } from "../../domain/task";
import { relayBridgeEvent } from "./handlers";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const OFFICE = "10000000-0000-4000-8000-000000000001";
const AGENT = "10000000-0000-4000-8000-000000000002";
const OTHER_AGENT = "10000000-0000-4000-8000-000000000004";
const TASK = "10000000-0000-4000-8000-000000000003";
const UNKNOWN = "20000000-0000-4000-8000-000000000000";
const ATTEMPT = "30000000-0000-4000-8000-000000000001";
const OLD_ATTEMPT = "30000000-0000-4000-8000-000000000002";

const usage = {
  inputTokens: 10,
  outputTokens: 20,
  cacheReadInputTokens: 1,
  cacheCreationInputTokens: 2,
  costUsd: 0.25,
  durationMs: 1500,
  numTurns: 3,
};

/** Tâche réservée ou en cours sous `ATTEMPT` : les fins ne s'appliquent qu'à la bonne tentative. */
const claimed = { attempt: { id: ATTEMPT, claimedAt: 4_000 } };

async function setup(task: Partial<Task> = {}) {
  const world = createHttpWorld({ ids: new UuidSequence(), clock: new FakeClock(5_000) });
  const uow = world.uowFor();
  const deps = world.deps;
  await uow.run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE, seats: 6 }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
    await tx.agents.save(agentFixture({ id: OTHER_AGENT, officeId: OFFICE }));
    await tx.tasks.save(taskFixture({ id: TASK, officeId: OFFICE, agentId: AGENT, ...task }));
  });
  const relay = (body: unknown, headers: Record<string, string> = {}) =>
    relayBridgeEvent(
      new Request("http://localhost:3000/api/bridge-events", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      deps,
    );
  const task$ = async () => (await uow.run((tx) => tx.tasks.get(TASK))) as Task;
  const entries = () => uow.snapshot().activity.filter((entry) => entry.taskId === TASK);
  return { uow, relay, task$, entries };
}

const started = { type: "task.started", taskId: TASK, agentId: AGENT, attemptId: ATTEMPT };
const completed = {
  type: "task.completed",
  taskId: TASK,
  agentId: AGENT,
  attemptId: ATTEMPT,
  result: "Voici le résultat.",
  truncated: false,
  usage,
};

async function body(response: Response) {
  return (await response.json()) as { outcome?: string; error?: { code: string; field?: string } };
}

describe("POST /api/bridge-events : événements de cycle de vie", () => {
  it("task.started : la tâche passe en cours (200 applied) et l'entrée est journalisée", async () => {
    const { relay, task$, entries } = await setup(claimed);
    const response = await relay(started);
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ outcome: "applied" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await task$()).toMatchObject({
      status: "in_progress",
      attempt: { id: ATTEMPT, claimedAt: 5_000 },
      updatedAt: 5_000,
    });
    expect(entries()).toMatchObject([{ kind: "task.started", agentId: AGENT, at: 5_000 }]);
  });

  it("task.completed : la tâche passe en revue avec résultat et consommation", async () => {
    const { relay, task$, entries } = await setup({ status: "in_progress", ...claimed });
    expect(await body(await relay(completed))).toEqual({ outcome: "applied" });
    expect(await task$()).toMatchObject({
      status: "review",
      result: "Voici le résultat.",
      resultTruncated: false,
      usage,
    });
    expect(entries().map((entry) => entry.kind)).toEqual(["task.completed"]);
  });

  it("task.completed avec verdict : accepté (la forme est revalidée, rien n'est persisté ici)", async () => {
    const { relay } = await setup({ status: "in_progress", ...claimed });
    const verdict = { outcome: "ko", comment: "À corriger.", missing: false };
    expect(await body(await relay({ ...completed, verdict }))).toEqual({ outcome: "applied" });
  });

  it("task.completed tronqué : resultTruncated est positionné", async () => {
    const { relay, task$ } = await setup({ status: "in_progress", ...claimed });
    await relay({ ...completed, truncated: true });
    expect(await task$()).toMatchObject({ status: "review", resultTruncated: true });
  });

  it("task.failed : retour à faire avec l'échec ; usage absent devient null", async () => {
    const { relay, task$ } = await setup({ status: "in_progress", ...claimed });
    const event = {
      type: "task.failed",
      taskId: TASK,
      agentId: AGENT,
      attemptId: ATTEMPT,
      reason: "max_turns",
      message: "trop long",
    };
    expect(await body(await relay(event))).toEqual({ outcome: "applied" });
    expect(await task$()).toMatchObject({
      status: "todo",
      failure: { kind: "failed", reason: "max_turns", message: "trop long" },
      usage: null,
    });
  });

  it("task.failed avec consommation : elle est conservée", async () => {
    const { relay, task$ } = await setup({ status: "in_progress", ...claimed });
    await relay({
      type: "task.failed",
      taskId: TASK,
      agentId: AGENT,
      attemptId: ATTEMPT,
      reason: "interrupted",
      message: "stop",
      usage,
    });
    expect(await task$()).toMatchObject({ status: "todo", usage });
  });

  it("task.rejected : la tâche reste à faire avec le refus", async () => {
    const { relay, task$, entries } = await setup(claimed);
    const event = {
      type: "task.rejected",
      taskId: TASK,
      agentId: AGENT,
      attemptId: ATTEMPT,
      reason: "agent_busy",
      message: "occupé",
    };
    expect(await body(await relay(event))).toEqual({ outcome: "applied" });
    expect(await task$()).toMatchObject({
      status: "todo",
      failure: { kind: "rejected", reason: "agent_busy", message: "occupé" },
    });
    expect(entries().map((entry) => entry.kind)).toEqual(["task.rejected"]);
  });
});

describe("POST /api/bridge-events : idempotence (plusieurs onglets)", () => {
  it("deux relais du même événement : un applied, un ignored, une seule entrée de journal", async () => {
    const { relay, entries, task$ } = await setup(claimed);
    const first = await body(await relay(started));
    const second = await body(await relay(started));
    expect([first.outcome, second.outcome]).toEqual(["applied", "ignored"]);
    expect(entries()).toHaveLength(1);
    expect((await task$()).status).toBe("in_progress");
  });

  it("deux relais simultanés (deux onglets) : un seul est appliqué", async () => {
    const { relay, entries } = await setup({ status: "in_progress", ...claimed });
    const outcomes = await Promise.all([relay(completed), relay(completed)]).then((responses) =>
      Promise.all(responses.map(async (response) => (await body(response)).outcome)),
    );
    expect([...outcomes].sort()).toEqual(["applied", "ignored"]);
    expect(entries()).toHaveLength(1);
  });

  it("ignore (200) la fin d'une exécution ancienne (autre attemptId), sans écrire", async () => {
    const { relay, task$, entries } = await setup({ status: "in_progress", ...claimed });
    expect(await body(await relay({ ...completed, attemptId: OLD_ATTEMPT }))).toEqual({
      outcome: "ignored",
    });
    expect((await task$()).status).toBe("in_progress");
    expect(entries()).toEqual([]);
  });

  it("ignore (200) un événement d'un autre agent ou hors de la machine à états, sans écrire", async () => {
    const { relay, task$, entries } = await setup();
    expect(await body(await relay({ ...started, agentId: OTHER_AGENT }))).toEqual({
      outcome: "ignored",
    });
    expect(await body(await relay(completed))).toEqual({ outcome: "ignored" });
    expect((await task$()).status).toBe("todo");
    expect(entries()).toEqual([]);
  });
});

describe("POST /api/bridge-events : refus", () => {
  it("répond 200 ignored pour une tâche inconnue ou supprimée (une fin rejouée ne doit pas bloquer le navigateur)", async () => {
    const { relay, entries } = await setup();
    for (const event of [started, completed]) {
      const response = await relay({ ...event, taskId: UNKNOWN });
      expect(response.status).toBe(200);
      expect(await body(response)).toEqual({ outcome: "ignored" });
    }
    expect(entries()).toEqual([]);
  });

  it.each(["agent.message", "agent.tool_use", "permission.request", "error", "inconnu.type"])(
    "répond 422 pour un événement qui n'est pas du cycle de vie d'une tâche : %s",
    async (type) => {
      const { relay } = await setup();
      const response = await relay({ type, taskId: TASK, agentId: AGENT, text: "x" });
      expect(response.status).toBe(422);
      expect((await body(response)).error).toMatchObject({ code: "invalid", field: "type" });
    },
  );

  it("répond 422 pour une consommation invalide (règle du domaine)", async () => {
    const { relay, entries } = await setup({ status: "in_progress", ...claimed });
    const response = await relay({ ...completed, usage: { ...usage, costUsd: -1 } });
    expect(response.status).toBe(422);
    expect((await body(response)).error).toMatchObject({ code: "invalid", field: "usage" });
    expect(entries()).toEqual([]);
  });

  it.each([
    ["corps non objet", [started]],
    ["type absent", { taskId: TASK, agentId: AGENT }],
    ["type non textuel", { type: 3, taskId: TASK, agentId: AGENT }],
    ["agentId absent", { type: "task.started", taskId: TASK, attemptId: ATTEMPT }],
    ["attemptId absent", { type: "task.started", taskId: TASK, agentId: AGENT }],
    ["attemptId non UUID", { ...started, attemptId: "abc" }],
    ["attemptId absent d'une fin", { ...completed, attemptId: undefined }],
    ["taskId non UUID", { ...started, taskId: "abc" }],
    ["clé inconnue", { ...started, extra: true }],
    ["resultat non textuel", { ...completed, result: 12 }],
    ["usage incomplet", { ...completed, usage: { inputTokens: 1 } }],
    [
      "raison inconnue de forme",
      { type: "task.failed", taskId: TASK, agentId: AGENT, reason: 7, message: "m" },
    ],
  ])("répond 400 pour une forme invalide : %s", async (_label, event) => {
    const { relay } = await setup();
    const response = await relay(event);
    expect(response.status).toBe(400);
    expect((await body(response)).error?.code).toBe("bad_request");
  });

  it("répond 400 pour un JSON invalide et applique la garde (hôte, origine, type de contenu)", async () => {
    const { relay, entries } = await setup();
    expect((await relay("{")).status).toBe(400);
    expect((await relay(started, { host: "evil.example" })).status).toBe(403);
    expect((await relay(started, { origin: "http://evil.example" })).status).toBe(403);
    expect((await relay(started, { "content-type": "text/plain" })).status).toBe(415);
    expect(entries()).toEqual([]);
  });
});

describe("POST /api/bridge-events : livrables (#124)", () => {
  const report = (override: Record<string, unknown> = {}) => ({
    path: "docs/plan.md",
    title: "Plan",
    bytes: 12,
    origin: "created",
    ...override,
  });

  it("task.completed avec livrables : enregistrés avec la fin, une seule fois même relayés par deux onglets", async () => {
    const { relay, uow } = await setup({ status: "in_progress", ...claimed });
    const event = { ...completed, deliverables: [report(), report({ path: "m.html" })] };
    expect((await relay(event)).status).toBe(200);
    expect(await body(await relay(event))).toEqual({ outcome: "ignored" });
    expect(
      uow.snapshot().deliverables.map((d) => [d.taskId, d.agentId, d.officeId, d.path, d.kind]),
    ).toEqual([
      [TASK, AGENT, OFFICE, "docs/plan.md", "markdown"],
      [TASK, AGENT, OFFICE, "m.html", "html"],
    ]);
  });

  it("entrées invalides ignorées, fin de tâche appliquée (200, pas 422)", async () => {
    const { relay, uow, task$ } = await setup({ status: "in_progress", ...claimed });
    const response = await relay({
      ...completed,
      deliverables: [report({ path: "/etc/passwd" }), report({ path: ".env" }), report()],
      deliverablesTruncated: true,
    });
    expect(response.status).toBe(200);
    expect((await task$()).status).toBe("review");
    expect(uow.snapshot().deliverables.map((d) => d.path)).toEqual(["docs/plan.md"]);
  });

  it("un champ de contenu dans une entrée n'est jamais stocké", async () => {
    const { relay, uow } = await setup({ status: "in_progress", ...claimed });
    await relay({ ...completed, deliverables: [report({ content: "SECRET" }), report()] });
    expect(JSON.stringify(uow.snapshot().deliverables)).not.toContain("SECRET");
  });

  it("un champ de contenu au niveau de l'événement : 400, rien n'est écrit", async () => {
    const { relay, uow, task$ } = await setup({ status: "in_progress", ...claimed });
    const response = await relay({ ...completed, deliverables: [report()], content: "SECRET" });
    expect(response.status).toBe(400);
    expect((await task$()).status).toBe("in_progress");
    expect(uow.snapshot().deliverables).toEqual([]);
  });
});
