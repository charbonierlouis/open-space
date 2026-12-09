import { beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import type { PermissionRequest } from "../domain/session-events";
import { LiveSessions } from "./live-sessions";

const request = (requestId: string, expiresAt: number): PermissionRequest => ({
  requestId,
  agentId: "a1",
  taskId: "t1",
  toolUseId: "u1",
  tool: "Bash",
  title: "Exécuter : ls",
  input: {},
  truncated: false,
  expiresAt,
});

describe("LiveSessions", () => {
  let link: FakeSessionLink;
  let clock: FakeClock;
  let sessions: LiveSessions;
  let stop: () => void;
  let notified: number;

  beforeEach(() => {
    link = new FakeSessionLink();
    clock = new FakeClock(1_000);
    sessions = new LiveSessions(link, clock);
    notified = 0;
    sessions.subscribe(() => (notified += 1));
    stop = sessions.start();
  });

  it("démarre sans activité ni demande", () => {
    expect(sessions.getState()).toMatchObject({ activities: {}, permissions: [] });
  });

  it("tient l'activité par agent et prévient les abonnés", () => {
    link.emit({ type: "status", agentId: "a1", activity: "reading", taskId: "t1", detail: "x.ts" });
    expect(sessions.getState().activities.a1).toMatchObject({
      activity: "reading",
      detail: "x.ts",
      since: 1_000,
    });
    expect(notified).toBe(1);
  });

  it("garde la même référence d'état quand rien ne change", () => {
    const before = sessions.getState();
    link.emit({ type: "status", agentId: "a1", activity: "idle" });
    expect(sessions.getState()).toBe(before);
    expect(notified).toBe(0);
  });

  it("liste les demandes en attente puis les retire à leur résolution", () => {
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    expect(sessions.getState().permissions.map((r) => r.requestId)).toEqual(["r1"]);
    link.emit({
      type: "permission_resolved",
      requestId: "r1",
      agentId: "a1",
      taskId: "t1",
      outcome: "allowed",
    });
    expect(sessions.getState().permissions).toEqual([]);
  });

  it("écarte à la lecture une demande expirée, avec une nouvelle référence d'état", () => {
    link.emit({ type: "permission_requested", request: request("r1", 2_000) });
    const before = sessions.getState();
    expect(before.permissions).toHaveLength(1);
    expect(before.nextExpiryAt).toBe(2_000);
    clock.advance(1_500);
    const after = sessions.getState();
    expect(after).not.toBe(before);
    expect(after.permissions).toEqual([]);
    expect(after.nextExpiryAt).toBeNull();
  });

  it("vide tout quand l'ordinateur n'est plus relié", () => {
    link.emit({ type: "status", agentId: "a1", activity: "thinking", taskId: "t1" });
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    link.emit({ type: "unlinked" });
    expect(sessions.getState()).toMatchObject({ activities: {}, permissions: [] });
  });

  it("forget retire une demande localement", () => {
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    sessions.forget("r1");
    expect(sessions.getState().permissions).toEqual([]);
  });

  it("n'écoute plus le lien après l'arrêt", () => {
    stop();
    expect(link.listenerCount).toBe(0);
    link.emit({ type: "status", agentId: "a1", activity: "thinking", taskId: "t1" });
    expect(sessions.getState().activities).toEqual({});
  });

  it("tient le journal de chaque agent et prévient les abonnés", () => {
    link.emit({ type: "status", agentId: "a1", activity: "reading", taskId: "t1" });
    link.emit({
      type: "tool",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u",
      tool: "Read",
      input: { file_path: "a.ts" },
    });
    const journal = sessions.getState().journals["a1"];
    expect(journal?.entries.map((e) => e.kind)).toEqual(["started", "read"]);
    expect(notified).toBe(2);
  });

  it("garde le journal quand l'ordinateur est délié", () => {
    link.emit({ type: "status", agentId: "a1", activity: "reading", taskId: "t1" });
    link.emit({ type: "unlinked" });
    expect(sessions.getState().journals["a1"]?.entries).toHaveLength(1);
  });

  it("expose le navigateur de l'agent et prévient les abonnés", () => {
    expect(sessions.getState().browsers).toEqual({});
    link.emit({ type: "browser_state", agentId: "a1", state: "active", url: "https://a.fr/" });
    expect(sessions.getState().browsers["a1"]?.state).toBe("active");
    expect(notified).toBe(1);
    link.emit({ type: "unlinked" });
    expect(sessions.getState().browsers).toEqual({});
  });
});
