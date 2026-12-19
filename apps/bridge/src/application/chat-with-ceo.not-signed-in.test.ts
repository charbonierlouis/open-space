import { describe, expect, it } from "vitest";
import type { CeoChatEvent } from "../domain/ceo/chat/events";
import { ClaudeNotSignedInError } from "../domain/sessions/not-signed-in";
import { chatRequest } from "../testing/ceo-chat-fixtures";
import { FakeCeoChatResponder } from "../testing/fake-ceo-chat-responder";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { ChatWithCeo } from "./chat-with-ceo";

function setup() {
  const responder = new FakeCeoChatResponder();
  const logger = new FakeLogger();
  const chat = new ChatWithCeo({ responder, scheduler: new ManualScheduler(), logger });
  const emitted: CeoChatEvent[] = [];
  const start = () => chat.execute("c1", chatRequest({ requestId: "m1" }), (e) => emitted.push(e));
  return { responder, emitted, start, logger };
}

describe("ChatWithCeo : Claude non connecté (#216)", () => {
  it.each([
    ["erreur typée", new ClaudeNotSignedInError()],
    ["message du SDK", new Error("Not logged in · Please run /login")],
  ])("%s : ceo.chat_failed not_signed_in, message du bridge", async (_label, error) => {
    const { responder, emitted, start } = setup();
    const done = start();
    responder.calls[0]!.reject(error);
    await done;
    expect(emitted.at(-1)).toEqual({
      kind: "CeoChatFailed",
      requestId: "m1",
      reason: "not_signed_in",
      message: "Claude n'est pas connecté sur cet ordinateur",
    });
  });

  it("une autre erreur reste execution_error", async () => {
    const { responder, emitted, start } = setup();
    const done = start();
    responder.calls[0]!.reject(new Error("réseau"));
    await done;
    expect(emitted.at(-1)).toMatchObject({ reason: "execution_error" });
  });
});
