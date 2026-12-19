import { describe, expect, it } from "vitest";
import type { CeoRequest } from "../domain/ceo/ceo-request";
import { ClaudeNotSignedInError } from "../domain/sessions/not-signed-in";
import { FakeCeoDecider } from "../testing/fake-ceo-decider";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { DecideCeo } from "./decide-ceo";

const request: CeoRequest = {
  requestId: "r1",
  task: { id: "t1", title: "Corriger", description: "" },
  team: [],
  model: "",
};

function setup() {
  const decider = new FakeCeoDecider();
  const publisher = new RecordingEventPublisher();
  const decide = new DecideCeo({
    decider,
    publisher,
    scheduler: new ManualScheduler(),
    logger: new FakeLogger(),
  });
  return { decider, publisher, decide };
}

describe("DecideCeo : Claude non connecté (#216)", () => {
  it.each([
    ["erreur typée", new ClaudeNotSignedInError()],
    ["message du SDK", new Error("OAuth token has expired")],
  ])("%s : CeoFailed not_signed_in, message du bridge", async (_label, error) => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request);
    decider.calls[0]!.reject(error);
    await done;
    expect(publisher.events.at(-1)).toEqual({
      kind: "CeoFailed",
      requestId: "r1",
      taskId: "t1",
      reason: "not_signed_in",
      message: "Claude n'est pas connecté sur cet ordinateur",
    });
  });

  it("une autre erreur reste execution_error", async () => {
    const { decider, publisher, decide } = setup();
    const done = decide.execute(request);
    decider.calls[0]!.reject(new Error("réseau"));
    await done;
    expect(publisher.events.at(-1)).toMatchObject({ reason: "execution_error" });
  });
});
