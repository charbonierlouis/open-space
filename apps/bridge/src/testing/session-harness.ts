import { FINISH_RETENTION_MS, MAX_REPLAYED_FINISHES } from "@open-space/shared/contracts";
import { createSessionCore, type SessionCore } from "../application/session-core";
import type { AssignTaskCommand } from "../application/assign-task";
import { FakeAgentSessionLauncher } from "./fake-agent-session-launcher";
import { FakeClock } from "./fake-clock";
import { FakeIdGenerator } from "./fake-id-generator";
import { InMemoryWorkspaceFileSystem } from "./in-memory-workspace-file-system";
import { ManualScheduler } from "./manual-scheduler";
import { RecordingEventPublisher } from "./recording-event-publisher";
import { createToolHarness, type ToolHarness } from "./tool-harness";

/** Cœur des sessions câblé sur des doubles en mémoire de tous les ports. */
export interface SessionHarness {
  core: SessionCore;
  launcher: FakeAgentSessionLauncher;
  publisher: RecordingEventPublisher;
  clock: FakeClock;
  scheduler: ManualScheduler;
  fs: InMemoryWorkspaceFileSystem;
  /** Outils (liaison, coffre, consentement) câblés sur les mêmes fs et publieur. */
  tools: ToolHarness;
}

export function createHarness(options: { maxConcurrentAgents?: number } = {}): SessionHarness {
  const launcher = new FakeAgentSessionLauncher();
  const publisher = new RecordingEventPublisher();
  const clock = new FakeClock(1_000);
  const scheduler = new ManualScheduler();
  const fs = new InMemoryWorkspaceFileSystem().addDir("/ws/projet").addDir("/ws/autre");
  const tools = createToolHarness({ fs, publisher });
  const core = createSessionCore({
    tools: tools.core,
    launcher,
    fs,
    clock,
    scheduler,
    ids: new FakeIdGenerator(),
    publisher,
    workspaceRoot: "/ws",
    maxConcurrentAgents: options.maxConcurrentAgents ?? 3,
    finishedLog: { maxEntries: MAX_REPLAYED_FINISHES, retentionMs: FINISH_RETENTION_MS },
  });
  return { core, launcher, publisher, clock, scheduler, fs, tools };
}

/** Commande d'affectation par défaut (agent `a1`, tâche `t1`, dossier `projet`). */
export function assignCommand(
  over: Partial<Omit<AssignTaskCommand, "spec">> & {
    spec?: Partial<AssignTaskCommand["spec"]>;
  } = {},
): AssignTaskCommand {
  const { spec, ...rest } = over;
  return {
    taskId: "t1",
    attemptId: "at1",
    prompt: "go",
    ...rest,
    spec: {
      agentId: "a1",
      systemPrompt: "Sois bref",
      model: "",
      allowedTools: ["Read"],
      toolApproval: "ask_always",
      workingDirectory: "projet",
      ...spec,
    },
  };
}
