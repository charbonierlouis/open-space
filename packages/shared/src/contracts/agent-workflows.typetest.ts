/**
 * Tests de types des workflows créés et lancés par un agent (#213, protocole v24) : catalogue des
 * workflows du contexte d'organisation, nouvelles sortes d'action et de résultat, `create_task`
 * lancé dans un workflow, codes de refus et version d'introduction négociée.
 * Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`).
 * Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  AgentAction,
  AgentActionKind,
  AgentActionOutcome,
  AgentActionRefusalCode,
  AgentActionResult,
  AgentTaskCreated,
  AgentTaskCreation,
  AgentWorkflowCheckStep,
  AgentWorkflowContinuation,
  AgentWorkflowCreated,
  AgentWorkflowCreation,
  AgentWorkflowRunStarted,
  AgentWorkflowStart,
  AgentWorkflowStarted,
  AgentWorkflowStep,
  AgentWorkflowWorkStep,
  Id,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  SILENT_ORGANISATION_TOOLS,
} from "../domain";
import {
  type AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION as CONTRACT_AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  type AgentOrganisationContext,
  type AgentWorkflowContext,
  type AppCommand,
  type BridgeEvent,
  type OrganisationWorkflow,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type AgentActionEvent = Extract<BridgeEvent, { type: "agent.action" }>;

export type AgentWorkflowsContractTypeTests = [
  // Protocole v24 ou plus : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v23.
  // (au moins v24 : les versions suivantes gardent les workflows créés par un agent)
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6
        | 7
        | 8
        | 9
        | 10
        | 11
        | 12
        | 13
        | 14
        | 15
        | 16
        | 17
        | 18
        | 19
        | 20
        | 21
        | 22
        | 23
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION, 24>>,
  Expect<Equal<typeof CONTRACT_AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION, 24>>,
  // Cinq outils silencieux, noms complets du serveur d'organisation.
  Expect<
    Equal<
      (typeof SILENT_ORGANISATION_TOOLS)[number],
      | "mcp__open_space_organisation__list_team"
      | "mcp__open_space_organisation__create_task"
      | "mcp__open_space_organisation__list_workflows"
      | "mcp__open_space_organisation__create_workflow"
      | "mcp__open_space_organisation__start_workflow"
    >
  >,
  // Contexte : un seul champ facultatif porte le catalogue et les budgets (absent : outils v23).
  Expect<
    Equal<
      keyof AgentOrganisationContext,
      "offices" | "team" | "sourceDepth" | "remainingTaskCreations" | "workflows"
    >
  >,
  Expect<Equal<AgentOrganisationContext["workflows"], AgentWorkflowContext | undefined>>,
  Expect<
    Equal<
      keyof AgentWorkflowContext,
      "catalog" | "truncated" | "remainingWorkflowCreations" | "remainingWorkflowStarts"
    >
  >,
  Expect<Equal<AgentWorkflowContext["catalog"], OrganisationWorkflow[]>>,
  Expect<
    Equal<
      keyof OrganisationWorkflow,
      "workflowId" | "name" | "description" | "stepCount" | "agentIds" | "needsRepair"
    >
  >,
  Expect<Equal<OrganisationWorkflow["agentIds"], Id[]>>,
  // Trois sortes d'action, chacune avec un résultat de même sorte.
  Expect<Equal<AgentActionKind, "create_task" | "create_workflow" | "start_workflow">>,
  Expect<Equal<AgentAction, AgentTaskCreation | AgentWorkflowCreation | AgentWorkflowStart>>,
  Expect<Equal<AgentActionResult, AgentTaskCreated | AgentWorkflowCreated | AgentWorkflowStarted>>,
  Expect<Equal<AgentAction["kind"], AgentActionResult["kind"]>>,
  Expect<Equal<AgentActionEvent["action"], AgentAction>>,
  // `create_task` peut lancer la tâche créée dans un workflow.
  Expect<Equal<AgentTaskCreation["workflowId"], Id | undefined>>,
  Expect<
    Equal<
      keyof AgentWorkflowCreation,
      "kind" | "name" | "description" | "steps" | "startStepId" | "maxLoops"
    >
  >,
  Expect<Equal<AgentWorkflowCreation["steps"], AgentWorkflowStep[]>>,
  Expect<Equal<AgentWorkflowStep, AgentWorkflowWorkStep | AgentWorkflowCheckStep>>,
  Expect<
    Equal<
      keyof AgentWorkflowWorkStep,
      "id" | "type" | "title" | "instructions" | "agentId" | "next"
    >
  >,
  Expect<
    Equal<
      keyof AgentWorkflowCheckStep,
      "id" | "type" | "title" | "instructions" | "agentId" | "onOk" | "onKo"
    >
  >,
  // Chaque étape d'un workflow créé par un agent a son agent (jamais nul).
  Expect<Equal<AgentWorkflowStep["agentId"], Id>>,
  Expect<Equal<AgentWorkflowContinuation["kind"], "end" | "step">>,
  Expect<Equal<keyof AgentWorkflowStart, "kind" | "workflowId" | "taskId">>,
  Expect<Equal<keyof AgentWorkflowRunStarted, "runId" | "workflowId" | "agentId">>,
  Expect<Equal<keyof AgentWorkflowCreated, "kind" | "workflowId">>,
  Expect<Equal<keyof AgentWorkflowStarted, "kind" | "taskId" | "runId" | "workflowId" | "agentId">>,
  // Tâche créée : « En cours » seulement si elle a été lancée dans un workflow.
  Expect<
    Equal<
      Extract<AgentTaskCreated, { taskStatus: "in_progress" }>["workflowRun"],
      AgentWorkflowRunStarted
    >
  >,
  Expect<Equal<AgentTaskCreated["taskStatus"], "todo" | "backlog" | "in_progress">>,
  Expect<
    Equal<
      Exclude<
        AgentActionRefusalCode,
        | "invalid_action"
        | "unknown_agent"
        | "unknown_office"
        | "depth_exceeded"
        | "budget_exhausted"
        | "source_inactive"
        | "unavailable"
      >,
      "unknown_workflow" | "workflow_not_launchable" | "task_not_launchable"
    >
  >,
];

export const agentWorkflowsContractValues = {
  // Site v24 vers un bridge v24 : contexte avec le catalogue et les budgets.
  organisation: {
    offices: [{ officeId: "o1", name: "Produit" }],
    team: [{ agentId: "a2", name: "Léa", role: "Développeuse", officeId: "o1" }],
    sourceDepth: 0,
    remainingTaskCreations: 5,
    workflows: {
      catalog: [
        {
          workflowId: "w1",
          name: "Développement relu",
          description: "",
          stepCount: 2,
          agentIds: ["a2"],
          needsRepair: false,
        },
      ],
      truncated: false,
      remainingWorkflowCreations: 2,
      remainingWorkflowStarts: 5,
    },
  } satisfies AgentOrganisationContext,
  createWorkflow: {
    type: "agent.action",
    requestId: "r1",
    taskId: "t1",
    attemptId: "at1",
    agentId: "a1",
    action: {
      kind: "create_workflow",
      name: "Développement relu",
      description: "Coder puis relire",
      steps: [
        {
          id: "dev",
          type: "work",
          title: "Développer",
          instructions: "Implémente la tâche.",
          agentId: "a2",
          next: { kind: "step", stepId: "review" },
        },
        {
          id: "review",
          type: "check",
          title: "Relire",
          instructions: "Relis le travail.",
          agentId: "a2",
          onOk: { kind: "end" },
          onKo: { kind: "step", stepId: "dev" },
        },
      ],
      startStepId: "dev",
      maxLoops: 3,
    },
  } satisfies BridgeEvent,
  startWorkflow: {
    type: "agent.action",
    requestId: "r2",
    taskId: "t1",
    attemptId: "at1",
    agentId: "a1",
    action: { kind: "start_workflow", workflowId: "w1", taskId: "t2" },
  } satisfies BridgeEvent,
  createTaskInWorkflow: {
    type: "agent.action",
    requestId: "r3",
    taskId: "t1",
    attemptId: "at1",
    agentId: "a1",
    action: { kind: "create_task", title: "Livrer la page", workflowId: "w1" },
  } satisfies BridgeEvent,
  created: {
    type: "agent.action_result",
    requestId: "r1",
    outcome: { status: "done", result: { kind: "create_workflow", workflowId: "w2" } },
  } satisfies AppCommand,
  started: {
    type: "agent.action_result",
    requestId: "r2",
    outcome: {
      status: "done",
      result: {
        kind: "start_workflow",
        taskId: "t2",
        runId: "run1",
        workflowId: "w1",
        agentId: "a2",
      },
    },
  } satisfies AppCommand,
  createdInWorkflow: {
    type: "agent.action_result",
    requestId: "r3",
    outcome: {
      status: "done",
      result: {
        kind: "create_task",
        taskId: "t3",
        taskStatus: "in_progress",
        officeId: "o1",
        workflowRun: { runId: "run2", workflowId: "w1", agentId: "a2" },
      },
    },
  } satisfies AppCommand,
  refused: {
    type: "agent.action_result",
    requestId: "r2",
    outcome: { status: "refused", code: "task_not_launchable", message: "Tâche non lançable." },
  } satisfies AppCommand,
};

export const queuedTaskWithRun: AgentActionOutcome = {
  status: "done",
  result: {
    kind: "create_task",
    taskId: "t3",
    taskStatus: "todo",
    officeId: "o1",
    // @ts-expect-error une tâche lancée dans un workflow est « En cours », jamais « À faire »
    workflowRun: { runId: "run2", workflowId: "w1", agentId: "a2" },
  },
};

export const stepWithoutAgent: AgentWorkflowStep = {
  id: "dev",
  type: "work",
  title: "Développer",
  instructions: "Code",
  // @ts-expect-error une étape d'un workflow créé par un agent a toujours son agent
  agentId: null,
  next: { kind: "end" },
};

// @ts-expect-error le lancement désigne toujours sa tâche cible
export const startWithoutTask: AgentWorkflowStart = { kind: "start_workflow", workflowId: "w1" };

export const unknownWorkflowRefusal: AgentActionOutcome = {
  status: "refused",
  // @ts-expect-error code du domaine web, pas du langage ubiquitaire du canal
  code: "workflow_run_active",
  message: "",
};
