import { describe, expect, it, vi } from "vitest";
import type { TaskUsage } from "@open-space/shared/domain";
import type { FakeLaunch } from "../testing/fake-agent-session-launcher";
import { assignCommand, createHarness } from "../testing/session-harness";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.01,
  durationMs: 12,
  numTurns: 2,
};

describe("AssignTask — démarrage", () => {
  it("démarre la session : task.started puis thinking, moteur lancé avec spec, prompt et dossier réel", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ spec: { workingDirectory: "projet/../projet" } }));

    expect(h.publisher.events).toEqual([
      { kind: "TaskStarted", taskId: "t1", agentId: "a1" },
      { kind: "AgentActivityChanged", agentId: "a1", taskId: "t1", activity: "thinking" },
    ]);
    expect(h.launcher.launches).toHaveLength(1);
    const { request } = h.launcher.launches[0]!;
    expect(request.prompt).toBe("go");
    expect(request.cwd).toBe("/ws/projet");
    expect(request.spec.agentId).toBe("a1");
    expect(h.core.activeCount).toBe(1);
    expect(h.core.runningCount).toBe(1);
  });

  it("refuse un dossier de travail invalide sans lancer le moteur", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ spec: { workingDirectory: "../dehors" } }));
    expect(h.publisher.events).toEqual([
      expect.objectContaining({
        kind: "TaskRejected",
        taskId: "t1",
        agentId: "a1",
        reason: "invalid_working_directory",
      }),
    ]);
    expect(h.launcher.launches).toHaveLength(0);
    expect(h.core.activeCount).toBe(0);
  });

  it("refuse dans l'ordre : task_already_running, agent_busy, capacity_reached, dossier invalide", () => {
    const h = createHarness({ maxConcurrentAgents: 2 });
    h.core.assignTask.execute(assignCommand());
    h.core.assignTask.execute(assignCommand({ taskId: "t1", spec: { agentId: "a2" } }));
    h.core.assignTask.execute(assignCommand({ taskId: "t2" }));
    h.core.assignTask.execute(assignCommand({ taskId: "t3", spec: { agentId: "a2" } }));
    h.core.assignTask.execute(
      assignCommand({
        taskId: "t4",
        spec: { agentId: "a3", workingDirectory: "../dehors" },
      }),
    );
    expect(h.publisher.labels()).toEqual([
      "TaskStarted",
      "activity:thinking",
      "TaskRejected:task_already_running",
      "TaskRejected:agent_busy",
      "TaskStarted",
      "activity:thinking",
      "TaskRejected:capacity_reached",
    ]);
    expect(h.launcher.launches).toHaveLength(2);
  });

  it("refuse toute affectation après l'arrêt demandé", () => {
    const h = createHarness();
    void h.core.shutdown.execute();
    h.core.assignTask.execute(assignCommand());
    expect(h.publisher.events).toEqual([
      expect.objectContaining({ kind: "TaskRejected", reason: "capacity_reached" }),
    ]);
  });
});

describe("AssignTask — messages de la session", () => {
  it("relaie le texte de l'agent", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({ kind: "text", text: "bonjour" });
    return vi.waitFor(() =>
      expect(h.publisher.ofKind("AgentSpoke")).toEqual([
        { kind: "AgentSpoke", agentId: "a1", taskId: "t1", text: "bonjour" },
      ]),
    );
  });

  it("appel d'outil : ToolUsed (entrée intégrale) puis activité décrite", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({
      kind: "tool_use",
      toolUseId: "u1",
      tool: "Read",
      input: { file_path: "a.txt" },
    });
    await vi.waitFor(() => expect(h.publisher.ofKind("ToolUsed")).toHaveLength(1));
    expect(h.publisher.events.slice(-2)).toEqual([
      {
        kind: "ToolUsed",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "Read",
        input: { file_path: "a.txt" },
      },
      {
        kind: "AgentActivityChanged",
        agentId: "a1",
        taskId: "t1",
        activity: "reading",
        detail: "Lit a.txt",
      },
    ]);
  });

  it("résultats d'outils : un événement par résultat, puis un seul retour à thinking", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({
      kind: "tool_results",
      results: [
        { toolUseId: "u1", isError: false, content: "ok" },
        { toolUseId: "u2", isError: true, content: "refusé" },
      ],
    });
    await vi.waitFor(() => expect(h.publisher.ofKind("ToolResultReceived")).toHaveLength(2));
    expect(h.publisher.labels().slice(2)).toEqual([
      "ToolResultReceived",
      "ToolResultReceived",
      "activity:thinking",
    ]);
    expect(h.publisher.ofKind("ToolResultReceived")[1]).toMatchObject({
      toolUseId: "u2",
      isError: true,
      content: "refusé",
    });
  });

  it("résultats d'outils vides : ni événement ni changement d'activité", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({ kind: "tool_results", results: [] });
    h.launcher.launches[0]!.push({ kind: "text", text: "après" });
    await vi.waitFor(() => expect(h.publisher.ofKind("AgentSpoke")).toHaveLength(1));
    expect(h.publisher.labels()).toEqual(["TaskStarted", "activity:thinking", "AgentSpoke"]);
  });

  it("succès : TaskCompleted puis done, agent réassignable aussitôt, boucle close sans attendre la fin du flux", async () => {
    const h = createHarness({ maxConcurrentAgents: 1 });
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({ kind: "completed", result: "fini", usage });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.events.slice(2)).toEqual([
      { kind: "TaskCompleted", taskId: "t1", agentId: "a1", result: "fini", usage },
      { kind: "AgentActivityChanged", agentId: "a1", taskId: "t1", activity: "done" },
    ]);
    // Le moteur n'a pas terminé son flux : la boucle sort d'elle-même et ferme la session.
    await vi.waitFor(() => expect(h.core.runningCount).toBe(0));
    expect(h.launcher.launches[0]!.closed).toBe(1);
    h.core.assignTask.execute(assignCommand({ taskId: "t2" }));
    expect(h.publisher.ofKind("TaskStarted")).toHaveLength(2);
  });

  it("échec rapporté par le moteur : TaskFailed (avec consommation) puis error", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({
      kind: "failed",
      reason: "max_turns",
      message: "nombre maximal de tours atteint",
      usage,
    });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.events.slice(2)).toEqual([
      {
        kind: "TaskFailed",
        taskId: "t1",
        agentId: "a1",
        reason: "max_turns",
        message: "nombre maximal de tours atteint",
        usage,
      },
      { kind: "AgentActivityChanged", agentId: "a1", taskId: "t1", activity: "error" },
    ]);
  });

  it("flux terminé sans résultat : execution_error", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.end();
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.ofKind("TaskFailed")).toEqual([
      expect.objectContaining({
        reason: "execution_error",
        message: "la session s'est terminée sans résultat",
      }),
    ]);
    expect(h.publisher.ofKind("TaskFailed")[0]).not.toHaveProperty("usage");
  });

  it("flux en erreur : execution_error avec le message (Error ou valeur quelconque)", async () => {
    const h = createHarness({ maxConcurrentAgents: 2 });
    h.core.assignTask.execute(assignCommand());
    h.core.assignTask.execute(assignCommand({ taskId: "t2", spec: { agentId: "a2" } }));
    h.launcher.launches[0]!.fail(new Error("réseau coupé"));
    h.launcher.launches[1]!.fail("texte brut");
    await vi.waitFor(() => expect(h.publisher.ofKind("TaskFailed")).toHaveLength(2));
    expect(h.publisher.ofKind("TaskFailed").map((e) => e.message)).toEqual([
      "réseau coupé",
      "texte brut",
    ]);
  });

  it("échec synchrone au lancement : execution_error", async () => {
    const h = createHarness();
    h.launcher.launchError = new Error("sdk indisponible");
    h.core.assignTask.execute(assignCommand());
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.ofKind("TaskFailed")).toEqual([
      expect.objectContaining({ reason: "execution_error", message: "sdk indisponible" }),
    ]);
  });

  it("ignore les messages livrés après la fin de la tâche (un seul événement final)", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    launch.push({ kind: "completed", result: "ok", usage });
    launch.push({ kind: "text", text: "trop tard" });
    launch.push({ kind: "failed", reason: "execution_error", message: "x" });
    await vi.waitFor(() => expect(h.core.runningCount).toBe(0));
    expect(h.publisher.ofKind("AgentSpoke")).toHaveLength(0);
    expect(h.publisher.ofKind("TaskFailed")).toHaveLength(0);
    expect(h.publisher.ofKind("TaskCompleted")).toHaveLength(1);
  });
});

describe("AssignTask — garde d'outils transmise au moteur", () => {
  it("refuse un outil fichier hors du dossier de travail (confinement)", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ spec: { allowedTools: ["Read"] } }));
    const { guard } = h.launcher.launches[0]!.callbacks;
    expect(await guard({ tool: "Read", input: { file_path: "../autre/x" } })).toMatchObject({
      decision: "deny",
    });
  });

  it("outil autorisé : aucune décision ; outil non autorisé : ask", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ spec: { allowedTools: ["Read"] } }));
    const { guard } = h.launcher.launches[0]!.callbacks;
    expect(await guard({ tool: "Read", input: { file_path: "a.txt" } })).toEqual({
      decision: "none",
    });
    expect(await guard({ tool: "Bash", input: { command: "ls" } })).toEqual({ decision: "ask" });
  });

  it("la politique auto_read_only auto-approuve la lecture seule", async () => {
    const h = createHarness();
    h.core.assignTask.execute(
      assignCommand({ spec: { allowedTools: [], toolApproval: "auto_read_only" } }),
    );
    const { guard } = h.launcher.launches[0]!.callbacks;
    expect(await guard({ tool: "Grep", input: {} })).toEqual({ decision: "none" });
  });
});

describe("AssignTask — l'agent est de nouveau disponible après chaque fin", () => {
  const endings: Array<[string, (launch: FakeLaunch) => void, string]> = [
    ["succès", (l) => l.push({ kind: "completed", result: "ok", usage }), "TaskCompleted"],
    [
      "échec max_turns",
      (l) => l.push({ kind: "failed", reason: "max_turns", message: "x", usage }),
      "TaskFailed",
    ],
    [
      "échec d'exécution",
      (l) => l.push({ kind: "failed", reason: "execution_error", message: "x" }),
      "TaskFailed",
    ],
    ["exception du moteur", (l) => l.fail(new Error("réseau coupé")), "TaskFailed"],
    ["flux terminé sans résultat", (l) => l.end(), "TaskFailed"],
  ];

  it.each(endings)(
    "%s : exactement un événement final, puis nouvelle affectation acceptée",
    async (_n, finish, kind) => {
      const h = createHarness({ maxConcurrentAgents: 1 });
      h.core.assignTask.execute(assignCommand());
      finish(h.launcher.launches[0]!);
      await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
      expect(h.publisher.events.filter((e) => e.kind === kind)).toHaveLength(1);
      expect(
        h.publisher.events.filter((e) => e.kind === "TaskCompleted" || e.kind === "TaskFailed"),
      ).toHaveLength(1);

      h.core.assignTask.execute(assignCommand({ taskId: "t2" }));
      expect(h.publisher.ofKind("TaskRejected")).toEqual([]);
      expect(h.publisher.ofKind("TaskStarted").map((e) => e.taskId)).toEqual(["t1", "t2"]);
      expect(h.core.activeCount).toBe(1);
    },
  );
});
