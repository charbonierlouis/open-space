import { FORBIDDEN_TOOL_MESSAGE } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import { AnswerPermission } from "./answer-permission";
import { LiveSessions } from "./live-sessions";

function setup() {
  const link = new FakeSessionLink();
  const sessions = new LiveSessions(link, new FakeClock(0));
  sessions.start();
  link.emit({
    type: "permission_requested",
    request: {
      requestId: "r1",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Bash",
      title: "Exécuter : ls",
      input: {},
      truncated: false,
      expiresAt: 10_000,
    },
  });
  return { link, sessions, answer: new AnswerPermission(link, sessions) };
}

describe("AnswerPermission", () => {
  it("envoie permission.response (accord) et retire la demande localement", () => {
    const { link, sessions, answer } = setup();
    expect(answer.execute("r1", { allow: true })).toBe(true);
    expect(link.sent).toEqual([{ type: "AnswerPermission", requestId: "r1", allow: true }]);
    expect(sessions.getState().permissions).toEqual([]);
  });

  it("transmet « toujours » à la commande (le lien décide s'il part, selon la version)", () => {
    const { link, answer } = setup();
    answer.execute("r1", { allow: true, alwaysAllow: true });
    expect(link.sent).toEqual([
      { type: "AnswerPermission", requestId: "r1", allow: true, alwaysAllow: true },
    ]);
  });

  it("un refus ne porte jamais « toujours »", () => {
    const { link, answer } = setup();
    answer.execute("r1", { allow: false, alwaysAllow: true });
    expect(link.sent).toEqual([{ type: "AnswerPermission", requestId: "r1", allow: false }]);
  });

  it("transmet la raison du refus", () => {
    const { link, answer } = setup();
    answer.execute("r1", { allow: false, message: "Trop risqué" });
    expect(link.sent).toEqual([
      { type: "AnswerPermission", requestId: "r1", allow: false, message: "Trop risqué" },
    ]);
  });

  it("garde la demande quand l'ordinateur n'est pas relié (la réponse n'est pas partie)", () => {
    const { link, sessions, answer } = setup();
    link.linked = false;
    expect(answer.execute("r1", { allow: true })).toBe(false);
    expect(sessions.getState().permissions).toHaveLength(1);
  });

  it("un accord pour un outil devenu interdit est converti en refus (règle réévaluée à la réponse, #69)", () => {
    const link = new FakeSessionLink();
    const rules = { forbidden: false };
    const sessions = new LiveSessions(link, new FakeClock(0), () => rules.forbidden);
    sessions.start();
    link.emit({
      type: "permission_requested",
      request: {
        requestId: "r1",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "Bash",
        title: "Exécuter : ls",
        input: {},
        truncated: false,
        expiresAt: 10_000,
      },
    });
    // La demande est arrivée avant que la règle connaisse l'agent : elle est montrée.
    expect(sessions.getState().permissions).toHaveLength(1);
    rules.forbidden = true;
    expect(new AnswerPermission(link, sessions).execute("r1", { allow: true })).toBe(true);
    expect(link.sent).toEqual([
      { type: "AnswerPermission", requestId: "r1", allow: false, message: FORBIDDEN_TOOL_MESSAGE },
    ]);
    expect(sessions.getState().permissions).toEqual([]);
  });
});
