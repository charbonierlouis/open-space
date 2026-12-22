import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { CeoChatHooks } from "../../application/ports/ceo-chat-responder";
import type { CeoRequest } from "../../domain/ceo/ceo-request";
import { ClaudeNotSignedInError } from "../../domain/sessions/not-signed-in";
import { chatRequest } from "../../testing/ceo-chat-fixtures";
import type { QueryFn } from "./claude-agent-session-launcher";
import { ClaudeCeoChatResponder } from "./claude-ceo-chat-responder";
import { ClaudeCeoDecider } from "./claude-ceo-decider";

const queryOf =
  (messages: unknown[]): QueryFn =>
  () => {
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };

const notLoggedIn = {
  type: "result",
  subtype: "success",
  is_error: true,
  result: "Not logged in · Please run /login",
  usage: {},
};
const otherFailure = { ...notLoggedIn, result: "boum" };

const hooks: CeoChatHooks = {
  onText: () => {},
  proposeTask: () => ({ accepted: true }),
  proposeRoutine: () => ({ accepted: true }),
  proposeRecruitment: () => ({ accepted: true }),
};
const decideRequest: CeoRequest = {
  requestId: "r1",
  task: { id: "t1", title: "Corriger", description: "" },
  team: [],
  model: "",
};

describe("ClaudeCeoChatResponder : non connecté (#216)", () => {
  it("rejette avec ClaudeNotSignedInError", async () => {
    await expect(
      new ClaudeCeoChatResponder(queryOf([notLoggedIn])).respond(
        chatRequest(),
        hooks,
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(ClaudeNotSignedInError);
  });

  it("une autre erreur de résultat reste une Error ordinaire", async () => {
    const failure = new ClaudeCeoChatResponder(queryOf([otherFailure])).respond(
      chatRequest(),
      hooks,
      new AbortController().signal,
    );
    await expect(failure).rejects.toThrow(/a échoué/);
    await expect(failure).rejects.not.toBeInstanceOf(ClaudeNotSignedInError);
  });
});

describe("ClaudeCeoDecider : non connecté (#216)", () => {
  it("rejette avec ClaudeNotSignedInError", async () => {
    await expect(
      new ClaudeCeoDecider(queryOf([notLoggedIn])).decide(
        decideRequest,
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(ClaudeNotSignedInError);
  });

  it("une autre erreur de résultat reste une Error ordinaire", async () => {
    const failure = new ClaudeCeoDecider(queryOf([otherFailure])).decide(
      decideRequest,
      new AbortController().signal,
    );
    await expect(failure).rejects.toThrow(/a échoué/);
    await expect(failure).rejects.not.toBeInstanceOf(ClaudeNotSignedInError);
  });
});
