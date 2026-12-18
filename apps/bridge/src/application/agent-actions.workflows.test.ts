import {
  AGENT_ACTION_TIMEOUT_MS,
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  type AgentActionOutcome,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  organisationContext,
  workflowDraftInput,
  workflowsContext,
} from "../testing/organisation-fixtures";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness, settle } from "../testing/session-harness";

const V23 = AGENT_ACTIONS_PROTOCOL_VERSION;
const V24 = AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION;

const WORKFLOW_CREATED: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_workflow", workflowId: "w9" },
};
const RUN = { runId: "r1", workflowId: "w1", agentId: "a2" };
const STARTED: AgentActionOutcome = {
  status: "done",
  result: { kind: "start_workflow", ...RUN, taskId: "t9" },
};
const TASK_LAUNCHED: AgentActionOutcome = {
  status: "done",
  result: {
    kind: "create_task",
    taskId: "t9",
    taskStatus: "in_progress",
    officeId: "o2",
    workflowRun: RUN,
  },
};
const TASK_PLAIN: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_task", taskId: "t9", taskStatus: "todo", officeId: "o2" },
};
const refused = (
  code: "invalid_action" | "unknown_workflow" | "unavailable",
  message: string,
): AgentActionOutcome => ({
  status: "refused",
  code,
  message,
});

function start(
  over: {
    creations?: number;
    starts?: number;
    taskCreations?: number;
    connections?: string[];
    versions?: Record<string, number>;
    workflows?: boolean;
  } = {},
) {
  const h = createHarness();
  h.agentActionAudience.open = over.connections ?? ["c1"];
  for (const [id, version] of Object.entries(over.versions ?? {})) {
    h.agentActionAudience.versions.set(id, version);
  }
  h.core.assignTask.execute(
    assignCommand({
      organisation: organisationContext({
        remainingTaskCreations: over.taskCreations ?? 5,
        ...(over.workflows === false
          ? {}
          : {
              workflows: workflowsContext({
                remainingWorkflowCreations: over.creations ?? 2,
                remainingWorkflowStarts: over.starts ?? 5,
              }),
            }),
      }),
    }),
  );
  const launch = h.launcher.launches[0]!;
  const org = launch.callbacks.organisation!;
  const requested = () => h.publisher.ofKind("AgentActionRequested");
  return { h, org, wf: org.workflows!, requested };
}

describe("sans le contexte des workflows (#213)", () => {
  it("les outils de workflows n'existent pas : seuls list_team et create_task", () => {
    const { org } = start({ workflows: false });
    expect(org.workflows).toBeUndefined();
  });

  it("create_task avec workflowId est refusé, rien n'est émis", async () => {
    const { org, requested } = start({ workflows: false });
    expect(await org.createTask({ title: "Doc", workflowId: "w1" })).toMatchObject({ ok: false });
    expect(requested()).toHaveLength(0);
  });
});

describe("outil create_workflow — aller-retour avec le site (#213)", () => {
  it("diffuse agent.action avec le brouillon validé (défauts complétés, superflu retiré) et attend", async () => {
    const { wf, requested } = start();
    const minimal = { ...workflowDraftInput, description: undefined, maxLoops: undefined };
    let settled = false;
    void wf.createWorkflow({ ...minimal, extra: "retiré" }).then(() => (settled = true));
    await settle();
    expect(requested()).toEqual([
      {
        kind: "AgentActionRequested",
        requestId: "req-1",
        taskId: "t1",
        attemptId: "at1",
        agentId: "a1",
        action: { kind: "create_workflow", ...minimal, description: "", maxLoops: 3 },
      },
    ]);
    expect(settled).toBe(false);
  });

  it("rend l'identifiant du workflow créé, sans erreur d'outil", async () => {
    const { h, wf } = start();
    const call = wf.createWorkflow(workflowDraftInput);
    expect(h.core.agentActions.answer("c1", "req-1", WORKFLOW_CREATED)).toBe("accepted");
    const result = await call;
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ text: expect.stringContaining("w9") });
  });

  it("un brouillon invalide est refusé avant toute émission, budgets intacts, message pour corriger", async () => {
    const { wf, requested } = start();
    const result = await wf.createWorkflow({ ...workflowDraftInput, steps: [] });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/étapes/) });
    expect(requested()).toHaveLength(0);
    expect(wf.listWorkflows()).toMatchObject({ text: expect.stringMatching(/2 workflow\(s\)/) });
  });

  it("un agent hors de l'équipe est refusé localement", async () => {
    const { wf, requested } = start();
    const draft = {
      ...workflowDraftInput,
      steps: [{ ...workflowDraftInput.steps[0], agentId: "inconnu" }],
    };
    expect(await wf.createWorkflow(draft)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/équipe/),
    });
    expect(requested()).toHaveLength(0);
  });

  it("le premier refus du domaine rendu par le serveur revient au modèle pour qu'il corrige", async () => {
    const { h, wf } = start();
    const call = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer(
      "c1",
      "req-1",
      refused("invalid_action", "« steps » : Une boucle doit être contrôlée."),
    );
    expect(await call).toMatchObject({
      ok: false,
      message: expect.stringContaining("Une boucle doit être contrôlée."),
    });
  });

  it("budget local : un refus définitif du serveur rend l'unité, le 3e workflow créé est refusé", async () => {
    const { h, wf, requested } = start();
    const first = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer("c1", "req-1", refused("invalid_action", "refus du serveur"));
    await first;
    const second = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer("c1", "req-2", WORKFLOW_CREATED);
    await second;
    const third = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer("c1", "req-3", WORKFLOW_CREATED);
    await third;
    const fourth = await wf.createWorkflow(workflowDraftInput);
    expect(fourth).toMatchObject({ ok: false, message: expect.stringMatching(/budget|plus de/i) });
    expect(requested()).toHaveLength(3);
  });

  it("budget local : un délai dépassé ou « unavailable » décompte (le serveur a pu aboutir)", async () => {
    const { h, wf, requested } = start();
    const first = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer("c1", "req-1", refused("unavailable", "serveur injoignable"));
    await first;
    const second = wf.createWorkflow(workflowDraftInput);
    h.scheduler.fireAll();
    await second;
    const third = await wf.createWorkflow(workflowDraftInput);
    expect(third).toMatchObject({ ok: false, message: expect.stringMatching(/budget|plus de/i) });
    expect(requested()).toHaveLength(2);
  });

  it("budget local : un lancement refusé définitivement rend son unité", async () => {
    const { h, wf } = start({ starts: 1 });
    const first = wf.startWorkflow({ workflowId: "w1", taskId: "t9" });
    h.core.agentActions.answer("c1", "req-1", refused("unknown_workflow", "inconnu"));
    await first;
    const second = wf.startWorkflow({ workflowId: "w1", taskId: "t9" });
    h.core.agentActions.answer("c1", "req-2", STARTED);
    expect(await second).toMatchObject({ ok: true });
  });

  it("budget local : create_task avec workflowId refusé rend tâche et lancement", async () => {
    const { h, org } = start({ starts: 1, taskCreations: 1 });
    const first = org.createTask({ title: "Doc", workflowId: "w1" });
    h.core.agentActions.answer("c1", "req-1", refused("unknown_workflow", "inconnu"));
    await first;
    const second = org.createTask({ title: "Doc", workflowId: "w1" });
    h.core.agentActions.answer("c1", "req-2", TASK_LAUNCHED);
    expect(await second).toMatchObject({ ok: true });
  });

  it("budget à 0 : l'outil existe mais l'appel est refusé localement, rien n'est émis", async () => {
    const { wf, requested } = start({ creations: 0 });
    expect(await wf.createWorkflow(workflowDraftInput)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/budget|plus de/i),
    });
    expect(requested()).toHaveLength(0);
  });

  it("délai de 30 s : erreur d'outil (le workflow a peut-être été créé), réponse tardive ignorée", async () => {
    const { h, wf } = start();
    const call = wf.createWorkflow(workflowDraftInput);
    expect(h.scheduler.pendingDelays).toContain(AGENT_ACTION_TIMEOUT_MS);
    h.scheduler.fireAll();
    expect(await call).toMatchObject({ ok: false, message: expect.stringMatching(/peut-être/) });
    expect(h.core.agentActions.answer("c1", "req-1", WORKFLOW_CREATED)).toBe("ignored");
  });

  it("une seule action en attente par session, toutes sortes confondues", async () => {
    const { org, wf, requested } = start();
    void wf.createWorkflow(workflowDraftInput);
    expect(await org.createTask({ title: "Autre" })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/en cours/),
    });
    expect(await wf.startWorkflow({ workflowId: "w1", taskId: "t9" })).toMatchObject({ ok: false });
    expect(requested()).toHaveLength(1);
  });
});

describe("list_workflows (#213)", () => {
  it("rend le catalogue du contexte et les budgets restants", () => {
    const { wf } = start();
    const result = wf.listWorkflows();
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({
      text: expect.stringMatching(/Revue de code[\s\S]*2 workflow\(s\)[\s\S]*5 lancement\(s\)/),
    });
  });

  it("ajoute les workflows créés pendant la session et décompte les budgets émis", async () => {
    const { h, wf } = start();
    const call = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer("c1", "req-1", WORKFLOW_CREATED);
    await call;
    const text = (wf.listWorkflows() as { text: string }).text;
    expect(text).toContain("w9");
    expect(text).toContain("Rédaction");
    expect(text).toMatch(/1 workflow\(s\)/);
  });

  it("un workflow dont la création a été refusée n'est pas listé", async () => {
    const { h, wf } = start();
    const call = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer("c1", "req-1", refused("invalid_action", "non"));
    await call;
    expect((wf.listWorkflows() as { text: string }).text).not.toContain("Rédaction");
  });
});

describe("outil start_workflow (#213)", () => {
  const input = { workflowId: "w1", taskId: "t9" };

  it("diffuse l'action validée (superflu retiré) et rend l'exécution lancée", async () => {
    const { h, wf, requested } = start();
    const call = wf.startWorkflow({ ...input, extra: 1 });
    await settle();
    expect(requested()[0]).toMatchObject({
      action: { kind: "start_workflow", workflowId: "w1", taskId: "t9" },
    });
    expect(h.core.agentActions.answer("c1", "req-1", STARTED)).toBe("accepted");
    const result = await call;
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ text: expect.stringContaining("r1") });
  });

  it("la tâche source comme cible est refusée localement", async () => {
    const { wf, requested } = start();
    expect(await wf.startWorkflow({ workflowId: "w1", taskId: "t1" })).toMatchObject({
      ok: false,
    });
    expect(requested()).toHaveLength(0);
  });

  it("n'exige pas que le workflow soit au catalogue (workflow créé pendant la session)", async () => {
    const { wf, requested } = start();
    void wf.startWorkflow({ workflowId: "w9", taskId: "t9" });
    expect(requested()).toHaveLength(1);
  });

  it("budget à 0 : refus local ; le 6e lancement est refusé", async () => {
    const zero = start({ starts: 0 });
    expect(await zero.wf.startWorkflow(input)).toMatchObject({ ok: false });
    expect(zero.requested()).toHaveLength(0);

    const { h, wf, requested } = start({ starts: 1 });
    const first = wf.startWorkflow(input);
    h.core.agentActions.answer("c1", "req-1", STARTED);
    await first;
    expect(await wf.startWorkflow(input)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/budget|plus de/i),
    });
    expect(requested()).toHaveLength(1);
  });

  it("refus du serveur (tâche non lançable…) rendu au modèle avec son message", async () => {
    const { h, wf } = start();
    const call = wf.startWorkflow(input);
    h.core.agentActions.answer("c1", "req-1", refused("unknown_workflow", "Workflow inconnu."));
    expect(await call).toMatchObject({
      ok: false,
      message: expect.stringContaining("Workflow inconnu."),
    });
  });

  it("résultat incohérent (autre tâche ou autre workflow) : invalide, la demande reste en attente", async () => {
    const { h, wf } = start();
    const call = wf.startWorkflow(input);
    const other = (over: object): AgentActionOutcome => ({
      status: "done",
      result: { kind: "start_workflow", ...RUN, taskId: "t9", ...over },
    });
    expect(h.core.agentActions.answer("c1", "req-1", other({ taskId: "t8" }))).toBe("invalid");
    expect(h.core.agentActions.answer("c1", "req-1", other({ workflowId: "w2" }))).toBe("invalid");
    expect(h.core.agentActions.answer("c1", "req-1", STARTED)).toBe("accepted");
    expect(await call).toMatchObject({ ok: true });
  });
});

describe("create_task avec workflowId (#213)", () => {
  const input = { title: "Écrire la doc", workflowId: "w1" };

  it("émet create_task + workflowId (sans agentId) et rend la tâche lancée, en cours chez l'agent de la 1re étape", async () => {
    const { h, org, requested } = start();
    const call = org.createTask(input);
    await settle();
    expect(requested()[0]).toMatchObject({
      action: { kind: "create_task", title: "Écrire la doc", workflowId: "w1" },
    });
    expect(h.core.agentActions.answer("c1", "req-1", TASK_LAUNCHED)).toBe("accepted");
    const result = await call;
    expect(result).toMatchObject({ ok: true, text: expect.stringContaining("Bob") });
    expect(result).toMatchObject({ text: expect.stringContaining("t9") });
  });

  it("consomme une création de tâche ET un lancement", async () => {
    const { h, org, wf } = start();
    void org.createTask(input);
    h.core.agentActions.answer("c1", "req-1", TASK_LAUNCHED);
    await settle();
    expect(org.listTeam()).toMatchObject({ text: expect.stringMatching(/4 tâche/) });
    expect(wf.listWorkflows()).toMatchObject({ text: expect.stringMatching(/4 lancement/) });
  });

  it("lancements épuisés : refus local, aucune tâche décomptée", async () => {
    const { org, requested } = start({ starts: 0 });
    expect(await org.createTask(input)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/lancement|workflow/i),
    });
    expect(requested()).toHaveLength(0);
    expect(org.listTeam()).toMatchObject({ text: expect.stringMatching(/5 tâche/) });
  });

  it("créations de tâches épuisées : refus local, aucun lancement décompté", async () => {
    const { org, wf, requested } = start({ taskCreations: 1 });
    void org.createTask({ title: "Première" });
    await settle();
    // la création de la première tâche décompte l'unique création restante
    const second = await org.createTask(input);
    expect(second).toMatchObject({ ok: false });
    expect(requested()).toHaveLength(1);
    expect(wf.listWorkflows()).toMatchObject({ text: expect.stringMatching(/5 lancement/) });
  });

  it("résultat incohérent avec la demande : invalide (pas de workflowRun, ou autre workflow)", async () => {
    const { h, org } = start();
    const call = org.createTask(input);
    expect(h.core.agentActions.answer("c1", "req-1", TASK_PLAIN)).toBe("invalid");
    const otherRun: AgentActionOutcome = {
      status: "done",
      result: {
        kind: "create_task",
        taskId: "t9",
        taskStatus: "in_progress",
        officeId: "o2",
        workflowRun: { ...RUN, workflowId: "w2" },
      },
    };
    expect(h.core.agentActions.answer("c1", "req-1", otherRun)).toBe("invalid");
    expect(h.core.agentActions.answer("c1", "req-1", TASK_LAUNCHED)).toBe("accepted");
    await call;
  });

  it("create_task sans workflowId : un workflowRun dans le résultat est invalide", async () => {
    const { h, org } = start();
    void org.createTask({ title: "Doc" });
    expect(h.core.agentActions.answer("c1", "req-1", TASK_LAUNCHED)).toBe("invalid");
    expect(h.core.agentActions.answer("c1", "req-1", TASK_PLAIN)).toBe("accepted");
  });
});

describe("versions de protocole des connexions (#213)", () => {
  it("create_workflow sans connexion v24 : erreur claire immédiate, rien n'est émis, budgets intacts", async () => {
    const { wf, requested } = start({ connections: ["c1"], versions: { c1: V23 } });
    const result = await wf.createWorkflow(workflowDraftInput);
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/connect/i) });
    expect(requested()).toHaveLength(0);
    expect(wf.listWorkflows()).toMatchObject({ text: expect.stringMatching(/2 workflow\(s\)/) });
  });

  it("start_workflow et create_task+workflowId : même refus sans connexion v24", async () => {
    const { org, wf, requested } = start({ connections: ["c1"], versions: { c1: V23 } });
    expect(await wf.startWorkflow({ workflowId: "w1", taskId: "t9" })).toMatchObject({ ok: false });
    expect(await org.createTask({ title: "Doc", workflowId: "w1" })).toMatchObject({ ok: false });
    expect(requested()).toHaveLength(0);
    expect(org.listTeam()).toMatchObject({ text: expect.stringMatching(/5 tâche/) });
  });

  it("create_task sans workflowId reste émis vers une connexion v23", async () => {
    const { org, requested } = start({ connections: ["c1"], versions: { c1: V23 } });
    void org.createTask({ title: "Doc" });
    expect(requested()).toHaveLength(1);
  });

  it("une réponse d'une connexion v23 à une action v24 : refusée (unsupported), ne compte pas", async () => {
    const { h, wf } = start({ connections: ["c1", "c2"], versions: { c1: V23, c2: V24 } });
    const call = wf.createWorkflow(workflowDraftInput);
    expect(h.core.agentActions.answer("c1", "req-1", WORKFLOW_CREATED, V23)).toBe("unsupported");
    expect(h.core.agentActions.answer("c1", "req-1", refused("invalid_action", "x"), V23)).toBe(
      "unsupported",
    );
    expect(h.core.agentActions.answer("c2", "req-1", WORKFLOW_CREATED, V24)).toBe("accepted");
    expect(await call).toMatchObject({ ok: true });
  });

  it("une réponse v23 à une action v23 reste acceptée", async () => {
    const { h, org } = start({ connections: ["c1"], versions: { c1: V23 } });
    const call = org.createTask({ title: "Doc" });
    expect(h.core.agentActions.answer("c1", "req-1", TASK_PLAIN, V23)).toBe("accepted");
    await call;
  });

  it("requestId inconnu depuis une connexion v23 : ignoré (pas d'erreur de version)", () => {
    const { h } = start();
    expect(h.core.agentActions.answer("c1", "inconnu", WORKFLOW_CREATED, V23)).toBe("ignored");
  });

  it("seule une connexion v24 attend la réponse : unavailable d'elle seule conclut", async () => {
    const { h, wf } = start({ connections: ["c1", "c2"], versions: { c1: V23, c2: V24 } });
    const call = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.answer(
      "c2",
      "req-1",
      { status: "refused", code: "unavailable", message: "x" },
      V24,
    );
    expect(await call).toMatchObject({ ok: false });
  });

  it("rejeu : une action v24 n'est jamais rejouée à une connexion v23, l'est à une v24", async () => {
    const { h, wf } = start();
    void wf.createWorkflow(workflowDraftInput);
    const old = new RecordingEventPublisher();
    h.core.agentActions.replayTo("c2", old, V23);
    expect(old.events).toEqual([]);
    const current = new RecordingEventPublisher();
    h.core.agentActions.replayTo("c3", current, V24);
    expect(current.ofKind("AgentActionRequested")).toHaveLength(1);
  });

  it("rejeu : une action v23 est rejouée à une connexion v23", async () => {
    const { h, org } = start();
    void org.createTask({ title: "Doc" });
    const old = new RecordingEventPublisher();
    h.core.agentActions.replayTo("c2", old, V23);
    expect(old.ofKind("AgentActionRequested")).toHaveLength(1);
  });

  it("la connexion qui n'a pas reçu l'action (v23, non rejouée) n'est pas attendue", async () => {
    const { h, wf } = start();
    const call = wf.createWorkflow(workflowDraftInput);
    h.core.agentActions.replayTo("c2", new RecordingEventPublisher(), V23);
    h.core.agentActions.answer(
      "c1",
      "req-1",
      { status: "refused", code: "unavailable", message: "x" },
      V24,
    );
    expect(await call).toMatchObject({ ok: false });
  });
});
