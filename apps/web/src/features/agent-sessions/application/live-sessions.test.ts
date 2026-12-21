import { FORBIDDEN_TOOL_MESSAGE } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import type { PermissionRequest, SessionEvent } from "../domain/session-events";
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

describe("LiveSessions : appels accordés automatiquement (#298)", () => {
  it("marque l'appel selon la règle au moment où il arrive, pas après", () => {
    const link = new FakeSessionLink();
    let trusted = false;
    const sessions = new LiveSessions(
      link,
      new FakeClock(1_000),
      () => false,
      () => trusted,
    );
    sessions.start();
    const call = (id: string): SessionEvent => ({
      type: "tool",
      agentId: "a1",
      taskId: "t1",
      toolUseId: id,
      tool: "mcp__slack__post",
      input: {},
    });
    link.emit(call("u1"));
    trusted = true;
    link.emit(call("u2"));
    const entries = sessions.getState().journals["a1"]?.entries ?? [];
    expect(entries.map((entry) => entry.autoAllowed === true)).toEqual([false, true]);
  });
});

describe("LiveSessions : refus automatique des outils interdits (#69)", () => {
  const forbids = (agentId: string, tool: string) => agentId === "a1" && tool === "Bash";

  const setup = () => {
    const link = new FakeSessionLink();
    const sessions = new LiveSessions(link, new FakeClock(1_000), forbids);
    let notified = 0;
    sessions.subscribe(() => (notified += 1));
    sessions.start();
    return { link, sessions, notified: () => notified };
  };

  it("refuse sans la montrer : réponse « allow: false » avec le message, aucune demande en attente", () => {
    const { link, sessions, notified } = setup();
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    expect(link.sent).toEqual([
      {
        type: "AnswerPermission",
        requestId: "r1",
        allow: false,
        message: FORBIDDEN_TOOL_MESSAGE,
      },
    ]);
    expect(sessions.getState().permissions).toEqual([]);
    expect(notified()).toBe(0);
  });

  it("montre une demande d'un outil permis, sans rien envoyer", () => {
    const { link, sessions } = setup();
    link.emit({ type: "permission_requested", request: { ...request("r1", 9_000), tool: "Edit" } });
    link.emit({
      type: "permission_requested",
      request: { ...request("r2", 9_000), agentId: "a2" },
    });
    expect(sessions.getState().permissions.map((r) => r.requestId)).toEqual(["r1", "r2"]);
    expect(link.sent).toEqual([]);
  });

  it("ne montre pas la demande interdite même si le lien est perdu avant la réponse", () => {
    const { link, sessions } = setup();
    link.linked = false;
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    expect(link.sent).toEqual([]);
    expect(sessions.getState().permissions).toEqual([]);
  });

  it("sans règle de refus (agents d'avant #69), toute demande est montrée", () => {
    const link = new FakeSessionLink();
    const sessions = new LiveSessions(link, new FakeClock(1_000));
    sessions.start();
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    expect(sessions.getState().permissions).toHaveLength(1);
    expect(link.sent).toEqual([]);
  });
});

describe("LiveSessions : règle réévaluée quand les agents changent (#69)", () => {
  // La règle ignore d'abord l'agent (organisation pas encore chargée), puis le connaît.
  const setup = () => {
    const link = new FakeSessionLink();
    const rules = { forbidden: false };
    const sessions = new LiveSessions(link, new FakeClock(1_000), () => rules.forbidden);
    sessions.start();
    return { link, sessions, rules };
  };

  it("rejoue le refus sur les demandes en attente : refus envoyé, demande retirée", () => {
    const { link, sessions, rules } = setup();
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    link.emit({ type: "permission_requested", request: { ...request("r2", 9_000), tool: "Read" } });
    expect(sessions.getState().permissions).toHaveLength(2);
    rules.forbidden = true;
    sessions.refuseForbiddenPending();
    expect(link.sent).toEqual([
      { type: "AnswerPermission", requestId: "r1", allow: false, message: FORBIDDEN_TOOL_MESSAGE },
      { type: "AnswerPermission", requestId: "r2", allow: false, message: FORBIDDEN_TOOL_MESSAGE },
    ]);
    expect(sessions.getState().permissions).toEqual([]);
  });

  it("ne touche à rien tant que la règle ne dit rien", () => {
    const { link, sessions } = setup();
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    const before = sessions.getState();
    sessions.refuseForbiddenPending();
    expect(link.sent).toEqual([]);
    expect(sessions.getState()).toBe(before);
  });

  it("garde la demande si le refus n'a pas pu partir (lien perdu)", () => {
    const { link, sessions, rules } = setup();
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    rules.forbidden = true;
    link.linked = false;
    sessions.refuseForbiddenPending();
    expect(sessions.getState().permissions).toHaveLength(1);
  });

  it("isForbiddenRequest : vrai pour une demande en attente dont l'outil est devenu interdit", () => {
    const { link, sessions, rules } = setup();
    link.emit({ type: "permission_requested", request: request("r1", 9_000) });
    expect(sessions.isForbiddenRequest("r1")).toBe(false);
    rules.forbidden = true;
    expect(sessions.isForbiddenRequest("r1")).toBe(true);
    expect(sessions.isForbiddenRequest("inconnue")).toBe(false);
  });
});
