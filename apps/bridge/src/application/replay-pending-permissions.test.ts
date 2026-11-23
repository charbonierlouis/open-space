import { describe, expect, it } from "vitest";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";

describe("ReplayPendingPermissions", () => {
  it("ne publie rien sans demande en attente", () => {
    const h = createHarness();
    const to = new RecordingEventPublisher();
    h.core.replayPendingPermissions.execute(to);
    expect(to.events).toEqual([]);
  });

  it("réémet un statut par agent (dernière demande) puis toutes les demandes, vers la destination donnée", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.core.assignTask.execute(assignCommand({ taskId: "t2", spec: { agentId: "a2" } }));
    const [l1, l2] = h.launcher.launches;
    void l1!.callbacks.askPermission(
      { tool: "Bash", input: { command: "a" }, toolUseId: "u1" },
      l1!.signal,
    );
    void l2!.callbacks.askPermission(
      { tool: "Bash", input: { command: "b" }, toolUseId: "u2" },
      l2!.signal,
    );
    void l1!.callbacks.askPermission(
      { tool: "Bash", input: { command: "c" }, toolUseId: "u3" },
      l1!.signal,
    );
    const published = h.publisher.events.length;

    const to = new RecordingEventPublisher();
    h.core.replayPendingPermissions.execute(to);

    expect(to.events.map((e) => e.kind)).toEqual([
      "AgentActivityChanged",
      "AgentActivityChanged",
      "PermissionRequested",
      "PermissionRequested",
      "PermissionRequested",
    ]);
    expect(to.ofKind("AgentActivityChanged").map((e) => [e.agentId, e.waitingFor?.input])).toEqual([
      ["a1", { command: "c" }],
      ["a2", { command: "b" }],
    ]);
    expect(to.ofKind("PermissionRequested").map((e) => e.requestId)).toEqual([
      "req-1",
      "req-2",
      "req-3",
    ]);
    // Rien n'est publié à tout le monde.
    expect(h.publisher.events).toHaveLength(published);
  });

  it("n'inclut plus une demande résolue", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    void launch.callbacks.askPermission(
      { tool: "Bash", input: {}, toolUseId: "u1" },
      launch.signal,
    );
    h.core.respondToPermission.execute("req-1", true);
    const to = new RecordingEventPublisher();
    h.core.replayPendingPermissions.execute(to);
    expect(to.events).toEqual([]);
  });
});
