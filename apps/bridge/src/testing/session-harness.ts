import {
  FINISH_RETENTION_MS,
  MAX_BROWSER_FRAME_DATA_LENGTH,
  MAX_BROWSER_FRAMES_PER_SECOND,
  MAX_REPLAYED_FINISHES,
} from "@open-space/shared/contracts";
import {
  createSessionCore,
  type SessionCore,
  type SessionCoreDeps,
} from "../application/session-core";
import type { BrowserDriver } from "../application/ports/browser-driver";
import type { AssignTaskCommand } from "../application/assign-task";
import { FakeAgentSessionLauncher, type FakeLaunch } from "./fake-agent-session-launcher";
import {
  FakeBrowserAudience,
  FakeBrowserDriver,
  FakeBrowserFrameChannel,
} from "./fake-browser-ports";
import { FakeAgentActionAudience } from "./fake-agent-action-audience";
import { FakeLogger } from "./fake-logger";
import { FakeWorkspaceSkillReader } from "./fake-workspace-skill-reader";
import { FakeClock } from "./fake-clock";
import { FakeIdGenerator } from "./fake-id-generator";
import { InMemoryWorkspaceFileSystem } from "./in-memory-workspace-file-system";
import { ManualScheduler } from "./manual-scheduler";
import { RecordingEventPublisher } from "./recording-event-publisher";
import { createToolHarness, type ToolHarness } from "./tool-harness";

/** Bornes des images du navigateur, telles que la composition les fournit au cœur. */
export const FRAME_LIMITS = {
  maxPerSecond: MAX_BROWSER_FRAMES_PER_SECOND,
  maxDataLength: MAX_BROWSER_FRAME_DATA_LENGTH,
} as const;

/** Laisse s'achever les tâches asynchrones en attente (démarrage et arrêt des flux d'images). */
export async function settle(): Promise<void> {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
}

/** Cœur des sessions câblé sur des doubles en mémoire de tous les ports. */
export interface SessionHarness<D extends BrowserDriver = FakeBrowserDriver> {
  core: SessionCore;
  launcher: FakeAgentSessionLauncher;
  publisher: RecordingEventPublisher;
  clock: FakeClock;
  scheduler: ManualScheduler;
  fs: InMemoryWorkspaceFileSystem;
  /** Outils (liaison, coffre, consentement) câblés sur les mêmes fs et publieur. */
  tools: ToolHarness;
  /** Navigateur piloté (#120) : pilote et registre des spectateurs en mémoire. */
  driver: D;
  audience: FakeBrowserAudience;
  /** Images envoyées à chaque connexion qui regarde. */
  frames: FakeBrowserFrameChannel;
  logger: FakeLogger;
  /** Skills de l'espace de travail (#209) : faux accès disque. */
  skills: FakeWorkspaceSkillReader;
  /** Connexions négociées en v23 ou plus (actions d'organisation, #212). */
  agentActionAudience: FakeAgentActionAudience;
}

export function createHarness<D extends BrowserDriver = FakeBrowserDriver>(
  options: {
    maxConcurrentAgents?: number;
    driver?: D;
    connectors?: SessionCoreDeps["connectors"];
    connectorTrust?: SessionCoreDeps["connectorTrust"];
  } = {},
): SessionHarness<D> {
  const launcher = new FakeAgentSessionLauncher();
  const publisher = new RecordingEventPublisher();
  const clock = new FakeClock(1_000);
  const scheduler = new ManualScheduler();
  const fs = new InMemoryWorkspaceFileSystem().addDir("/ws/projet").addDir("/ws/autre");
  const tools = createToolHarness({ fs, publisher });
  const driver = (options.driver ?? new FakeBrowserDriver()) as D;
  const audience = new FakeBrowserAudience();
  const frames = new FakeBrowserFrameChannel();
  const logger = new FakeLogger();
  const skills = new FakeWorkspaceSkillReader().addDir("/ws/projet").addDir("/ws/autre");
  const agentActionAudience = new FakeAgentActionAudience();
  const core = createSessionCore({
    tools: tools.core,
    browser: { driver, audience, frames, frameLimits: FRAME_LIMITS },
    logger,
    launcher,
    fs,
    skills,
    ...(options.connectors ? { connectors: options.connectors } : {}),
    ...(options.connectorTrust ? { connectorTrust: options.connectorTrust } : {}),
    agentActionAudience,
    clock,
    scheduler,
    ids: new FakeIdGenerator(),
    publisher,
    workspaceRoot: "/ws",
    maxConcurrentAgents: options.maxConcurrentAgents ?? 3,
    finishedLog: { maxEntries: MAX_REPLAYED_FINISHES, retentionMs: FINISH_RETENTION_MS },
  });
  return {
    core,
    launcher,
    publisher,
    clock,
    scheduler,
    fs,
    tools,
    driver,
    audience,
    frames,
    logger,
    skills,
    agentActionAudience,
  };
}

/** Référence de l'outil navigateur, telle que la reçoit `task.assign`. */
export const BROWSER_REF = { kind: "browser", id: "browser", name: "Navigateur" } as const;

/** Chemin de l'exécutable détecté dans les tests du navigateur. */
export const BROWSER_EXECUTABLE = "/usr/bin/chromium";

/**
 * Démarre une tâche dont l'agent dispose du navigateur (outil `browser` relié : un exécutable est
 * utilisable). `run` appelle un outil du navigateur comme le ferait le serveur MCP de la session.
 */
export function startBrowserTask(
  h: SessionHarness<BrowserDriver>,
  over: Parameters<typeof assignCommand>[0] = {},
): {
  launch: FakeLaunch;
  run: (tool: string, input?: unknown) => ReturnType<FakeLaunch["callbacks"]["runBrowserTool"]>;
} {
  // Un exécutable déjà réglé par le test (essai avec un vrai navigateur) est conservé.
  h.tools.locator.executable ??= BROWSER_EXECUTABLE;
  h.core.assignTask.execute(assignCommand({ tools: [BROWSER_REF], ...over }));
  const launch = h.launcher.launches.at(-1)!;
  return { launch, run: (tool, input = {}) => launch.callbacks.runBrowserTool({ tool, input }) };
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
