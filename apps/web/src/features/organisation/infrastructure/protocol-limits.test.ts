import {
  MAX_CEO_BRIEF_FIELD_LENGTH as PROTOCOL_FIELD,
  MAX_CEO_BRIEF_TITLE_LENGTH as PROTOCOL_TITLE,
  MAX_CEO_TEAM_SIZE as PROTOCOL_TEAM,
  MAX_EVENT_TEXT_LENGTH,
  type AppCommand,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { MAX_CEO_CHAT_MESSAGE_LENGTH, MAX_CEO_REPLY_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { CeoChatNotice } from "../application/ceo-chat-link";
import type { ConversationWindow } from "../application/conversation-api";
import {
  MAX_CHAT_TITLE_LENGTH,
  composeChatRequest,
  type ChatContext,
  type ChatRequest,
} from "../domain/ceo-chat";
import { MAX_CEO_MESSAGE_LENGTH, MAX_USER_MESSAGE_LENGTH } from "../domain/conversation";
import { MAX_CEO_BRIEF_FIELD_LENGTH, MAX_CEO_TEAM_SIZE } from "../domain/ceo-team";
import { MAX_TASK_RESULT_LENGTH } from "../domain/task";

describe("plafonds alignés sur le protocole", () => {
  it("le plafond du résultat d'une tâche égale celui des textes d'événement du bridge", () => {
    expect(MAX_TASK_RESULT_LENGTH).toBe(MAX_EVENT_TEXT_LENGTH);
  });

  it("les bornes de l'équipe du CEO égalent celles de ceo.decide", () => {
    expect(MAX_CEO_TEAM_SIZE).toBe(PROTOCOL_TEAM);
    expect(MAX_CEO_BRIEF_FIELD_LENGTH).toBe(PROTOCOL_FIELD);
  });
});

// --- Discussion avec le CEO (#126) : la commande composée par le web a la forme de ceo.message ---------

type CeoMessageCommand = Extract<AppCommand, { type: "ceo.message" }>;
type CeoMessageFields = Omit<CeoMessageCommand, "type">;

/** Vérification à la compilation : la requête du domaine web et le contrat sont la même forme. */
const requestIsCommand = (request: ChatRequest): CeoMessageFields => request;
const commandIsRequest = (command: CeoMessageFields): ChatRequest => command;
const contextIsContract = (context: ChatContext): CeoMessageCommand["context"] => context;
const contextFromContract = (context: CeoMessageCommand["context"]): ChatContext => context;
/** Les notices de l'adapter couvrent les quatre événements du protocole, avec leurs champs. */
type DeltaEvent = Extract<BridgeEvent, { type: "ceo.delta" }>;
type DoneEvent = Extract<BridgeEvent, { type: "ceo.done" }>;
type FailedEvent = Extract<BridgeEvent, { type: "ceo.chat_failed" }>;
const deltaFromEvent = (event: DeltaEvent): Extract<CeoChatNotice, { type: "delta" }> => ({
  type: "delta",
  requestId: event.requestId,
  seq: event.seq,
  text: event.text,
});
const doneFromEvent = (event: DoneEvent): Extract<CeoChatNotice, { type: "done" }> => ({
  type: "done",
  requestId: event.requestId,
  text: event.text,
  truncated: event.truncated,
  // Proposition de routine (#223) : contrat figé (#224), pas encore prise en charge par le
  // navigateur, qui n'annonce pas la v26 ; la sous-issue « navigateur » de #223 retire ce filtre.
  proposal: event.proposal?.kind === "routine" ? null : (event.proposal ?? null),
});
const failedFromEvent = (event: FailedEvent): Extract<CeoChatNotice, { type: "failed" }> => ({
  type: "failed",
  requestId: event.requestId,
  reason: event.reason,
  message: event.message,
});

describe("discussion avec le CEO : plafonds alignés sur le protocole (#126)", () => {
  it("le message de l'utilisateur et la réponse du CEO ne dépassent pas ceux du protocole", () => {
    expect(MAX_USER_MESSAGE_LENGTH).toBeLessThanOrEqual(MAX_CEO_CHAT_MESSAGE_LENGTH);
    expect(MAX_CEO_MESSAGE_LENGTH).toBeLessThanOrEqual(MAX_CEO_REPLY_LENGTH);
  });

  it("le plafond des titres égale celui de ceo.message (celui des octets vient du shared kernel)", () => {
    expect(MAX_CHAT_TITLE_LENGTH).toBe(PROTOCOL_TITLE);
  });

  it("la fenêtre de GetConversationContext devient une commande conforme au contrat", () => {
    const window: ConversationWindow = {
      conversationId: "conv-1",
      summary: null,
      messages: [
        {
          id: "m1",
          conversationId: "conv-1",
          seq: 1,
          author: "user",
          content: "Salut",
          proposal: null,
          createdAt: 1,
        },
      ],
    };
    const context: ChatContext = {
      now: 1,
      timeZone: "UTC",
      offices: [],
      team: [],
      tasks: [],
      tasksTruncated: false,
      routines: [],
      routinesTruncated: false,
    };
    const request = composeChatRequest({
      requestId: "r1",
      messageId: "m1",
      window,
      context,
      model: "",
      fits: () => true,
    });
    const fields: CeoMessageFields = requestIsCommand(request!);
    expect(commandIsRequest(fields)).toEqual(request);
    expect(contextFromContract(contextIsContract(context))).toEqual(context);
    expect(request).toMatchObject({ message: "Salut", history: [], summary: "" });
  });

  it("les notices reprennent les champs des événements", () => {
    expect(deltaFromEvent({ type: "ceo.delta", requestId: "r", seq: 0, text: "x" }).seq).toBe(0);
    expect(
      doneFromEvent({ type: "ceo.done", requestId: "r", text: "t", truncated: false }).proposal,
    ).toBeNull();
    expect(
      failedFromEvent({ type: "ceo.chat_failed", requestId: "r", reason: "timeout", message: "m" })
        .reason,
    ).toBe("timeout");
  });
});
