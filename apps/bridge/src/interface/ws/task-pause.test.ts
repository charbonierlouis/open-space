import type { AppCommand, BridgeEvent } from "@open-space/shared/contracts";
import { TASK_PAUSE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { TaskControlRejected } from "../../domain/sessions/events";
import { CommandDispatcher, type CommandDispatcherDeps } from "./command-dispatcher";
import { parseAppCommand } from "./command-parser";
import { toBridgeEvent } from "./event-mapper";
import { adaptForProtocol } from "./protocol-compat";

/** `task.pause`, `task.resume` et leurs événements sur le fil (#422). */
const V = TASK_PAUSE_PROTOCOL_VERSION;
const IDS = { taskId: "t1", attemptId: "at1" };
const RESUME = {
  type: "task.resume",
  ...IDS,
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "x",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
} as const satisfies AppCommand;
const parse = (command: unknown) => parseAppCommand(JSON.stringify(command));

describe("analyse", () => {
  it("task.pause", () => {
    expect(parse({ type: "task.pause", ...IDS })).toEqual({
      ok: true,
      command: { kind: "pauseTask", command: IDS },
    });
    expect(parse({ type: "task.pause", taskId: "t1", attemptId: "a b" })).toMatchObject({
      ok: false,
      taskId: "t1",
    });
    expect(parse({ type: "task.pause", attemptId: "at1" }).ok).toBe(false);
  });

  it("task.resume : mêmes validations que task.assign, sans consigne ni sorte d'étape", () => {
    const parsed = parse({ ...RESUME, prompt: "ignorée", stepKind: "check" });
    expect(parsed).toEqual({
      ok: true,
      command: {
        kind: "resumeTask",
        command: {
          ...IDS,
          spec: {
            agentId: "a1",
            systemPrompt: "x",
            model: "",
            allowedTools: ["Read"],
            toolApproval: "ask_always",
            workingDirectory: "projet",
          },
        },
      },
    });
    for (const over of [
      { tools: "x" },
      { browser: 3 },
      { organisation: 3 },
      { attemptId: "a b" },
    ]) {
      const refused = parse({ ...RESUME, ...over });
      expect(refused).toMatchObject({ ok: false, taskId: "t1" });
      expect(refused.ok ? "" : refused.error).toMatch(/^task\.resume : /);
    }
    expect(parse({ ...RESUME, agent: undefined }).ok).toBe(false);
  });
});

describe("aiguillage", () => {
  const setup = (answer: TaskControlRejected | null) => {
    const calls: unknown[][] = [];
    const replies: BridgeEvent[] = [];
    const record = (name: string) => ({
      execute: (command: unknown) => {
        calls.push([name, command]);
        return answer;
      },
    });
    const dispatcher = new CommandDispatcher({
      pauseTask: record("pause"),
      resumeTask: record("resume"),
    } as unknown as CommandDispatcherDeps);
    const dispatch = (command: AppCommand, protocolVersion = V) =>
      dispatcher.dispatch(parse(command), (event) => replies.push(event), {
        origin: "o",
        connectionId: "c",
        protocolVersion,
      });
    return { calls, replies, dispatch };
  };

  it("transmet aux cas d'usage ; un succès passe par les événements", () => {
    const { calls, replies, dispatch } = setup(null);
    dispatch({ type: "task.pause", ...IDS });
    dispatch(RESUME);
    expect(calls).toMatchObject([
      ["pause", IDS],
      ["resume", { ...IDS, canAskUser: true }],
    ]);
    expect(replies).toEqual([]);
  });

  it("répond un refus à l'émetteur seul", () => {
    const { replies, dispatch } = setup({
      kind: "TaskControlRejected",
      command: "resume",
      ...IDS,
      reason: "capacity_reached",
    });
    dispatch(RESUME);
    expect(replies).toEqual([
      { type: "task.control_rejected", command: "resume", ...IDS, reason: "capacity_reached" },
    ]);
  });

  it("commandes inconnues pour un site négocié plus bas", () => {
    const { calls, replies, dispatch } = setup(null);
    dispatch({ type: "task.pause", ...IDS }, V - 1);
    dispatch(RESUME, V - 1);
    expect(calls).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", taskId: "t1" },
      { type: "error", message: "type de commande inconnu", taskId: "t1" },
    ]);
  });
});

describe("événements", () => {
  const task = { ...IDS, agentId: "a1" };
  const pausedEvent = toBridgeEvent({ kind: "TaskPaused", ...task });

  it("traduit la pause et la reprise", () => {
    expect(pausedEvent).toEqual({ type: "task.paused", ...task });
    expect(
      toBridgeEvent({
        kind: "TaskResumed",
        ...task,
        unavailableTools: [{ toolId: "p", status: "changed" }],
      }),
    ).toEqual({
      type: "task.resumed",
      ...task,
      unavailableTools: [{ toolId: "p", status: "changed" }],
    });
  });

  it("ne sont pas envoyés à un site plus ancien", () => {
    expect(adaptForProtocol(pausedEvent, V)).toBe(pausedEvent);
    expect(adaptForProtocol(pausedEvent, V - 1)).toBeNull();
    const resumed = toBridgeEvent({ kind: "TaskResumed", ...task });
    expect(adaptForProtocol(resumed, V - 1)).toBeNull();
  });

  it("instantané : un site plus ancien voit la tâche en pause « en cours », jamais perdue", () => {
    const snapshot = toBridgeEvent({
      kind: "SessionsSnapshot",
      capacity: 3,
      running: [],
      paused: [task],
      finished: [],
    });
    expect(snapshot).toMatchObject({ running: [], paused: [task] });
    expect(adaptForProtocol(snapshot, V)).toBe(snapshot);
    expect(adaptForProtocol(snapshot, V - 1)).toEqual({
      type: "bridge.snapshot",
      capacity: 3,
      running: [{ ...task, activity: "idle" }],
      finished: [],
    });
  });

  it("instantané sans pause : même forme qu'avant", () => {
    const snapshot = toBridgeEvent({
      kind: "SessionsSnapshot",
      capacity: 3,
      running: [],
      paused: [],
      finished: [],
    });
    expect(snapshot).not.toHaveProperty("paused");
  });
});
