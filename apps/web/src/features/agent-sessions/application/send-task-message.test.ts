import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import { LiveSessions } from "./live-sessions";
import { SendTaskMessage } from "./send-task-message";

const input = {
  agentId: "a1",
  taskId: "t1",
  attemptId: "at1",
  messageId: "m1",
  text: "  Utilise le bleu ",
};

function setup() {
  const link = new FakeSessionLink();
  const sessions = new LiveSessions(link, new FakeClock(1_000));
  sessions.start();
  return { link, sessions, send: new SendTaskMessage(link, sessions) };
}
const entries = (sessions: LiveSessions) => sessions.getState().journals["a1"]?.entries ?? [];

describe("SendTaskMessage", () => {
  it("envoie le texte rogné et le note au journal", () => {
    const { link, sessions, send } = setup();
    expect(send.execute(input)).toBe(true);
    expect(link.sent).toEqual([
      {
        type: "SendTaskMessage",
        taskId: "t1",
        attemptId: "at1",
        messageId: "m1",
        text: "Utilise le bleu",
      },
    ]);
    expect(entries(sessions)).toMatchObject([{ kind: "user_message", delivery: "sending" }]);
  });

  it("ordinateur non relié : rien n'est noté", () => {
    const { link, sessions, send } = setup();
    link.linked = false;
    expect(send.execute(input)).toBe(false);
    expect(entries(sessions)).toEqual([]);
  });

  it.each([" ", "a".repeat(501)])("n'envoie pas un texte invalide", (text) => {
    const { link, send } = setup();
    expect(send.execute({ ...input, text })).toBe(false);
    expect(link.sent).toEqual([]);
  });
});
