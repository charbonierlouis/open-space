import type { AppCommand, BridgeEvent } from "@open-space/shared/contracts";
import { MAX_TASK_MESSAGE_LENGTH, TASK_MESSAGE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { SendTaskMessageCommand } from "../../application/send-task-message";
import type { TaskMessageRejected } from "../../domain/sessions/events";
import { formatEventLog } from "../log/event-log";
import { CommandDispatcher, type CommandDispatcherDeps } from "./command-dispatcher";
import { parseAppCommand } from "./command-parser";
import { toBridgeEvent } from "./event-mapper";
import { adaptForProtocol } from "./protocol-compat";

/** `task.message` et `task.message_status` sur le fil (#420). */
const COMMAND = {
  type: "task.message",
  taskId: "t1",
  attemptId: "at1",
  messageId: "m1",
  text: "Utilise le bleu",
} as const satisfies AppCommand;
const parse = (over: Record<string, unknown> = {}) =>
  parseAppCommand(JSON.stringify({ ...COMMAND, ...over }));
const REJECTED: TaskMessageRejected = {
  kind: "TaskMessageRejected",
  taskId: "t1",
  attemptId: "at1",
  messageId: "m1",
  reason: "task_finished",
};

describe("analyse de task.message", () => {
  it("traduit une commande valide, texte rogné", () => {
    expect(parse({ text: "  Utilise le bleu \n" })).toEqual({
      ok: true,
      command: {
        kind: "taskMessage",
        command: { taskId: "t1", attemptId: "at1", messageId: "m1", text: "Utilise le bleu" },
      },
    });
  });

  it.each([
    ["vide", { text: "  \n " }],
    ["non textuel", { text: 3 }],
    ["trop long", { text: "a".repeat(MAX_TASK_MESSAGE_LENGTH + 1) }],
    ["tentative mal formée", { attemptId: "a b" }],
  ])("refuse sans perdre l'identifiant du message : %s", (_, over) => {
    expect(parse(over)).toMatchObject({ ok: false, taskId: "t1", requestId: "m1" });
  });

  it("accepte un texte à la borne exacte", () => {
    expect(parse({ text: "a".repeat(MAX_TASK_MESSAGE_LENGTH) }).ok).toBe(true);
  });

  it("refuse un identifiant de message ou de tâche illisible, sans le renvoyer", () => {
    expect(parse({ messageId: "<b>" })).not.toHaveProperty("requestId");
    expect(parse({ taskId: "" })).toMatchObject({ ok: false });
  });
});

describe("aiguillage de task.message", () => {
  const setup = (answer: TaskMessageRejected | null) => {
    const calls: SendTaskMessageCommand[] = [];
    const replies: BridgeEvent[] = [];
    const dispatcher = new CommandDispatcher({
      sendTaskMessage: {
        execute: (command: SendTaskMessageCommand) => {
          calls.push(command);
          return answer;
        },
      },
    } as unknown as CommandDispatcherDeps);
    const dispatch = (protocolVersion = TASK_MESSAGE_PROTOCOL_VERSION) =>
      dispatcher.dispatch(parse(), (event) => replies.push(event), {
        origin: "o",
        connectionId: "c",
        protocolVersion,
      });
    return { calls, replies, dispatch };
  };

  it("transmet au cas d'usage ; accepté, l'annonce passe par les événements", () => {
    const { calls, replies, dispatch } = setup(null);
    dispatch();
    expect(calls).toHaveLength(1);
    expect(replies).toEqual([]);
  });

  it("répond un refus à l'émetteur seul, avec son motif", () => {
    const { replies, dispatch } = setup(REJECTED);
    dispatch();
    expect(replies).toEqual([
      {
        type: "task.message_status",
        taskId: "t1",
        attemptId: "at1",
        messageId: "m1",
        status: "rejected",
        reason: "task_finished",
      },
    ]);
  });

  it("commande inconnue pour un site négocié plus bas : rien n'est transmis", () => {
    const { calls, replies, dispatch } = setup(null);
    dispatch(TASK_MESSAGE_PROTOCOL_VERSION - 1);
    expect(calls).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", taskId: "t1", requestId: "m1" },
    ]);
  });
});

describe("task.message_status sur le fil", () => {
  const ids = { taskId: "t1", agentId: "a1", attemptId: "at1", messageId: "m1" };

  it("traduit l'envoi et la lecture", () => {
    expect(toBridgeEvent({ kind: "TaskMessageSent", ...ids, text: "bleu" })).toEqual({
      type: "task.message_status",
      ...ids,
      status: "sent",
      text: "bleu",
    });
    expect(toBridgeEvent({ kind: "TaskMessageRead", ...ids })).toEqual({
      type: "task.message_status",
      ...ids,
      status: "read",
    });
  });

  it("n'est pas envoyé à un site plus ancien", () => {
    const event = toBridgeEvent({ kind: "TaskMessageRead", ...ids });
    expect(adaptForProtocol(event, TASK_MESSAGE_PROTOCOL_VERSION)).toBe(event);
    expect(adaptForProtocol(event, TASK_MESSAGE_PROTOCOL_VERSION - 1)).toBeNull();
  });

  it("le journal local ne reprend pas le texte de l'utilisateur", () => {
    expect(formatEventLog(toBridgeEvent({ kind: "TaskMessageSent", ...ids, text: "bleu" }))).toBe(
      "[a1] task.message_status t1 m1 sent",
    );
  });
});
