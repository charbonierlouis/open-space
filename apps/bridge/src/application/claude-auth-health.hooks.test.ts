import { describe, expect, it } from "vitest";
import { chatRequest } from "../testing/ceo-chat-fixtures";
import { FakeCeoChatResponder } from "../testing/fake-ceo-chat-responder";
import { FakeCeoDecider } from "../testing/fake-ceo-decider";
import { FakeClaudeAuthHealth } from "../testing/fake-claude-auth-health";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { ChatWithCeo } from "./chat-with-ceo";
import { DecideCeo } from "./decide-ceo";

describe("authentification retenue : CEO (#216)", () => {
  function chatSetup() {
    const authHealth = new FakeClaudeAuthHealth();
    const responder = new FakeCeoChatResponder();
    const chat = new ChatWithCeo({
      responder,
      scheduler: new ManualScheduler(),
      logger: new FakeLogger(),
      authHealth,
    });
    return {
      authHealth,
      responder,
      run: () => chat.execute("c1", chatRequest({ requestId: "m1" }), () => {}),
    };
  }

  it("chat : not_signed_in signale un refus", async () => {
    const { authHealth, responder, run } = chatSetup();
    const done = run();
    responder.calls[0]!.reject(new Error("Not logged in · Please run /login"));
    await done;
    expect(authHealth.rejections).toBe(1);
  });

  it("chat : réponse réussie signale un succès", async () => {
    const { authHealth, responder, run } = chatSetup();
    const done = run();
    responder.calls[0]!.resolve({});
    await done;
    expect(authHealth.acceptances).toBe(1);
    expect(authHealth.rejections).toBe(0);
  });

  function decideSetup() {
    const authHealth = new FakeClaudeAuthHealth();
    const decider = new FakeCeoDecider();
    const decide = new DecideCeo({
      decider,
      publisher: new RecordingEventPublisher(),
      scheduler: new ManualScheduler(),
      logger: new FakeLogger(),
      authHealth,
    });
    const request = {
      requestId: "r1",
      task: { id: "t1", title: "Corriger", description: "" },
      team: [],
      model: "",
    };
    return { authHealth, decider, run: () => decide.execute(request) };
  }

  it("décision : not_signed_in signale un refus", async () => {
    const { authHealth, decider, run } = decideSetup();
    const done = run();
    decider.calls[0]!.reject(new Error("OAuth token has expired"));
    await done;
    expect(authHealth.rejections).toBe(1);
  });

  it("décision : une réponse signale un succès", async () => {
    const { authHealth, decider, run } = decideSetup();
    const done = run();
    decider.calls[0]!.resolve({ raw: { kind: "assign", agentId: "a1", reason: "x" } });
    await done;
    expect(authHealth.acceptances).toBe(1);
  });
});
