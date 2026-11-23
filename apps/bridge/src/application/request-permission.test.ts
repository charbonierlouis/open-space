import { describe, expect, it, vi } from "vitest";
import { PERMISSION_TIMEOUT_MS } from "@open-space/shared/domain";
import {
  DENY_CANCELLED_MESSAGE,
  DENY_DEFAULT_MESSAGE,
  DENY_TIMEOUT_MESSAGE,
} from "../domain/permissions/permission-request";
import { assignCommand, createHarness } from "../testing/session-harness";

const ask = (over: Record<string, unknown> = {}) => ({
  tool: "Bash",
  input: { command: "ls" },
  toolUseId: "u1",
  ...over,
});

/** Session démarrée, avec la demande de permission `ask` en attente. */
function pending(h = createHarness(), over: Record<string, unknown> = {}) {
  h.core.assignTask.execute(assignCommand());
  const launch = h.launcher.launches[0]!;
  const verdict = launch.callbacks.askPermission(ask(over) as never, launch.signal);
  return { h, launch, verdict };
}

describe("RequestPermission", () => {
  it("publie waiting_permission puis la demande (entrée intégrale, échéance, id non devinable)", () => {
    const { h } = pending(undefined, { decisionReason: "raison" });
    expect(h.publisher.events.slice(2)).toEqual([
      {
        kind: "AgentActivityChanged",
        agentId: "a1",
        taskId: "t1",
        activity: "waiting_permission",
        waitingFor: { tool: "Bash", input: { command: "ls" } },
      },
      {
        kind: "PermissionRequested",
        requestId: "req-1",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "Bash",
        input: { command: "ls" },
        decisionReason: "raison",
        expiresAt: 1_000 + PERMISSION_TIMEOUT_MS,
      },
    ]);
  });

  it("accord : permission résolue allowed, verdict allow, activité de l'outil rétablie", async () => {
    const { h, verdict } = pending();
    expect(h.core.respondToPermission.execute("req-1", true)).toBe(true);
    expect(await verdict).toEqual({ behavior: "allow" });
    expect(h.publisher.events.slice(4)).toEqual([
      {
        kind: "PermissionResolved",
        requestId: "req-1",
        agentId: "a1",
        taskId: "t1",
        outcome: "allowed",
      },
      {
        kind: "AgentActivityChanged",
        agentId: "a1",
        taskId: "t1",
        activity: "running_command",
        detail: "Exécute : ls",
      },
    ]);
  });

  it("refus : verdict deny avec la raison (ou le message par défaut), retour à thinking", async () => {
    const a = pending();
    a.h.core.respondToPermission.execute("req-1", false, "non merci");
    expect(await a.verdict).toEqual({ behavior: "deny", message: "non merci" });
    expect(a.h.publisher.labels().slice(-2)).toEqual([
      "PermissionResolved:denied",
      "activity:thinking",
    ]);

    const b = pending();
    b.h.core.respondToPermission.execute("req-1", false);
    expect(await b.verdict).toEqual({ behavior: "deny", message: DENY_DEFAULT_MESSAGE });
  });

  it("délai : refus qui demande de ne pas réessayer, minuterie de 5 minutes", async () => {
    const { h, verdict } = pending();
    expect(h.scheduler.pendingDelays).toEqual([PERMISSION_TIMEOUT_MS]);
    h.scheduler.fireAll();
    expect(await verdict).toEqual({ behavior: "deny", message: DENY_TIMEOUT_MESSAGE });
    expect(h.publisher.ofKind("PermissionResolved")[0]!.outcome).toBe("timeout");
  });

  it("annulation par le moteur : refus, la tâche continue (retour à thinking)", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    const controller = new AbortController();
    const verdict = launch.callbacks.askPermission(ask() as never, controller.signal);
    controller.abort();
    expect(await verdict).toEqual({ behavior: "deny", message: DENY_CANCELLED_MESSAGE });
    expect(h.publisher.labels().slice(-2)).toEqual([
      "PermissionResolved:cancelled",
      "activity:thinking",
    ]);
    expect(h.core.activeCount).toBe(1);
  });

  it("signal déjà annulé ou session terminée : refus immédiat, rien n'est publié", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    const before = h.publisher.events.length;
    const aborted = AbortSignal.abort();
    expect(await launch.callbacks.askPermission(ask() as never, aborted)).toEqual({
      behavior: "deny",
      message: DENY_CANCELLED_MESSAGE,
    });
    h.core.interruptAgent.execute("a1");
    const after = h.publisher.events.length;
    expect(
      await launch.callbacks.askPermission(ask() as never, new AbortController().signal),
    ).toEqual({
      behavior: "deny",
      message: DENY_CANCELLED_MESSAGE,
    });
    expect(before).toBe(2);
    expect(h.publisher.events).toHaveLength(after);
  });

  it("la fin de la tâche annule les demandes AVANT les événements finaux, sans statut intermédiaire", async () => {
    const { h, verdict } = pending();
    h.core.interruptAgent.execute("a1");
    expect(await verdict).toEqual({ behavior: "deny", message: DENY_CANCELLED_MESSAGE });
    expect(h.publisher.labels().slice(4)).toEqual([
      "PermissionResolved:cancelled",
      "TaskFailed:interrupted",
      "activity:idle",
    ]);
    expect(h.scheduler.pendingDelays).toEqual([]);
  });

  it("waiting_permission est conservé tant qu'une autre demande de l'agent attend", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    const first = launch.callbacks.askPermission(ask({ toolUseId: "u1" }) as never, launch.signal);
    void launch.callbacks.askPermission(ask({ toolUseId: "u2" }) as never, launch.signal);
    h.publisher.events.length = 0;

    h.core.respondToPermission.execute("req-1", true);
    await first;
    expect(h.publisher.labels()).toEqual(["PermissionResolved:allowed"]);

    // Pendant l'attente, un tool_use ne repasse pas l'agent en activité.
    launch.push({ kind: "tool_use", toolUseId: "u3", tool: "Read", input: {} });
    await vi.waitFor(() => expect(h.publisher.ofKind("ToolUsed")).toHaveLength(1));
    expect(h.publisher.labels()).toEqual(["PermissionResolved:allowed", "ToolUsed"]);

    h.core.respondToPermission.execute("req-2", false);
    await vi.waitFor(() => expect(h.publisher.labels().at(-1)).toBe("activity:thinking"));
  });

  it("résultat d'un outil pendant l'attente : pas de retour à thinking", async () => {
    const { h, launch, verdict } = pending();
    h.publisher.events.length = 0;
    launch.push({
      kind: "tool_results",
      results: [{ toolUseId: "autre", isError: false, content: "ok" }],
    });
    await vi.waitFor(() => expect(h.publisher.ofKind("ToolResultReceived")).toHaveLength(1));
    expect(h.publisher.labels()).toEqual(["ToolResultReceived"]);

    h.core.respondToPermission.execute("req-1", true);
    await verdict;
  });

  it("annulation par le moteur avec une autre demande en attente : pas de changement de statut", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    const controller = new AbortController();
    const first = launch.callbacks.askPermission(
      ask({ toolUseId: "u1" }) as never,
      controller.signal,
    );
    void launch.callbacks.askPermission(ask({ toolUseId: "u2" }) as never, launch.signal);
    h.publisher.events.length = 0;

    controller.abort();
    expect(await first).toEqual({ behavior: "deny", message: DENY_CANCELLED_MESSAGE });
    expect(h.publisher.labels()).toEqual(["PermissionResolved:cancelled"]);
  });
});
