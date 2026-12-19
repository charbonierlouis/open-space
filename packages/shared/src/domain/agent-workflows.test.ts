/**
 * Workflows créés et lancés par un agent (#213, protocole v24) : outils `list_workflows` /
 * `create_workflow` / `start_workflow` du serveur interne d'organisation, toujours exécutés sans
 * demande, budgets, codes de refus et version minimale de chaque action.
 */
import { describe, expect, it } from "vitest";
import {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_ACTION_KINDS,
  AGENT_ACTION_REFUSAL_CODES,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  CREATE_WORKFLOW_TOOL,
  DEFAULT_MAX_LOOPS,
  LIST_WORKFLOWS_TOOL,
  MAX_AGENT_WORKFLOW_INPUT_BYTES,
  MAX_MAX_LOOPS,
  MAX_ORGANISATION_WORKFLOWS,
  MAX_WORKFLOWS_CREATED_PER_TASK,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STARTS_PER_TASK,
  MAX_WORKFLOW_STEPS,
  MIN_MAX_LOOPS,
  MIN_PROTOCOL_VERSION,
  ORGANISATION_TOOLS,
  PROTOCOL_VERSION,
  SILENT_ORGANISATION_TOOLS,
  START_WORKFLOW_TOOL,
  TASK_ORGANISATION_TOOLS,
  WORKFLOW_ORGANISATION_TOOLS,
  agentActionProtocolVersion,
  alwaysAllowTargetOf,
  connectorIdOfTool,
  isAgentActionKind,
  isAgentActionRefusalCode,
  isAgentWorkflowBudget,
  isFinalAgentActionOutcome,
  isForbiddenTool,
  isSilentOperatingTool,
  isSilentOrganisationTool,
  organisationTools,
  silentOrganisationTools,
} from "./index";

const PREFIX = "mcp__open_space_organisation__";
const LIST_TEAM = `${PREFIX}list_team`;
const CREATE_TASK = `${PREFIX}create_task`;
const LIST_WORKFLOWS = `${PREFIX}list_workflows`;
const CREATE_WORKFLOW = `${PREFIX}create_workflow`;
const START_WORKFLOW = `${PREFIX}start_workflow`;

describe("version du protocole (#213)", () => {
  it("v24 : ajout pur, négocié ; la plage reste ouverte aux pairs v12", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(24);
    expect(AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION).toBe(24);
    expect(AGENT_ACTIONS_PROTOCOL_VERSION).toBe(23);
    expect(MIN_PROTOCOL_VERSION).toBe(12);
  });
});

describe("outils de workflows (#213)", () => {
  it("trois outils de workflows, après ceux des tâches dans le catalogue complet", () => {
    expect(LIST_WORKFLOWS_TOOL).toBe("list_workflows");
    expect(CREATE_WORKFLOW_TOOL).toBe("create_workflow");
    expect(START_WORKFLOW_TOOL).toBe("start_workflow");
    expect(TASK_ORGANISATION_TOOLS).toEqual(["list_team", "create_task"]);
    expect(WORKFLOW_ORGANISATION_TOOLS).toEqual([
      "list_workflows",
      "create_workflow",
      "start_workflow",
    ]);
    expect(ORGANISATION_TOOLS).toEqual([
      "list_team",
      "create_task",
      "list_workflows",
      "create_workflow",
      "start_workflow",
    ]);
  });

  it("outils présentés : ceux des workflows seulement si le contexte porte les workflows", () => {
    expect(organisationTools({ workflows: false })).toEqual(["list_team", "create_task"]);
    expect(organisationTools({ workflows: true })).toEqual([...ORGANISATION_TOOLS]);
  });

  it("outils silencieux : noms complets des cinq outils", () => {
    expect(SILENT_ORGANISATION_TOOLS).toEqual([
      LIST_TEAM,
      CREATE_TASK,
      LIST_WORKFLOWS,
      CREATE_WORKFLOW,
      START_WORKFLOW,
    ]);
  });

  it("silencieux dans la session : ceux des workflows seulement si le contexte les porte", () => {
    expect(silentOrganisationTools({ workflows: false })).toEqual([LIST_TEAM, CREATE_TASK]);
    expect(silentOrganisationTools({ workflows: true })).toEqual([...SILENT_ORGANISATION_TOOLS]);
  });

  it("isSilentOrganisationTool reconnaît les trois outils de workflows, rien d'approchant", () => {
    for (const tool of [LIST_WORKFLOWS, CREATE_WORKFLOW, START_WORKFLOW]) {
      expect(isSilentOrganisationTool(tool)).toBe(true);
    }
    expect(isSilentOrganisationTool(`${PREFIX}delete_workflow`)).toBe(false);
    expect(isSilentOrganisationTool("start_workflow")).toBe(false);
    expect(isSilentOrganisationTool(`${PREFIX}Start_Workflow`)).toBe(false);
  });

  it("ni outil de fonctionnement, ni interdit, ni cible de « Toujours autoriser »", () => {
    const strictest = {
      allowedTools: [],
      requestableTools: [],
      toolApproval: "ask_always" as const,
    };
    for (const tool of [LIST_WORKFLOWS, CREATE_WORKFLOW, START_WORKFLOW]) {
      expect(isSilentOperatingTool(tool)).toBe(false);
      expect(isForbiddenTool(tool, strictest)).toBe(false);
      expect(connectorIdOfTool(tool)).toBeUndefined();
      expect(alwaysAllowTargetOf(tool, { title: "x" })).toBeUndefined();
    }
  });
});

describe("garde-fous des workflows (#213)", () => {
  it("bornes décidées sur l'issue et invariants du workflow partagés", () => {
    expect(MAX_WORKFLOWS_CREATED_PER_TASK).toBe(2);
    expect(MAX_WORKFLOW_STARTS_PER_TASK).toBe(5);
    expect(MAX_ORGANISATION_WORKFLOWS).toBe(50);
    expect(MAX_AGENT_WORKFLOW_INPUT_BYTES).toBe(64 * 1024);
    expect(MAX_WORKFLOW_STEPS).toBe(20);
    expect(MIN_MAX_LOOPS).toBe(1);
    expect(MAX_MAX_LOOPS).toBe(10);
    expect(DEFAULT_MAX_LOOPS).toBe(3);
    expect(MAX_WORKFLOW_DESCRIPTION_LENGTH).toBe(500);
  });
});

describe("isAgentWorkflowBudget (#213)", () => {
  it("budgets entiers dans [0, maximum] : 0 est permis (l'appel sera refusé localement)", () => {
    expect(isAgentWorkflowBudget(0, 0)).toBe(true);
    expect(
      isAgentWorkflowBudget(MAX_WORKFLOWS_CREATED_PER_TASK, MAX_WORKFLOW_STARTS_PER_TASK),
    ).toBe(true);
  });

  it("valeurs hors contrat refusées", () => {
    expect(isAgentWorkflowBudget(-1, 0)).toBe(false);
    expect(isAgentWorkflowBudget(0, -1)).toBe(false);
    expect(isAgentWorkflowBudget(MAX_WORKFLOWS_CREATED_PER_TASK + 1, 0)).toBe(false);
    expect(isAgentWorkflowBudget(0, MAX_WORKFLOW_STARTS_PER_TASK + 1)).toBe(false);
    expect(isAgentWorkflowBudget(0.5, 0)).toBe(false);
    expect(isAgentWorkflowBudget(0, Number.NaN)).toBe(false);
    expect(isAgentWorkflowBudget(Number.POSITIVE_INFINITY, 0)).toBe(false);
  });
});

describe("sortes d'action et codes de refus (#213)", () => {
  it("trois sortes : création de tâche, création et lancement de workflow", () => {
    expect(AGENT_ACTION_KINDS).toEqual(["create_task", "create_workflow", "start_workflow"]);
    expect(isAgentActionKind("create_workflow")).toBe(true);
    expect(isAgentActionKind("start_workflow")).toBe(true);
    expect(isAgentActionKind("list_workflows")).toBe(false);
  });

  it("trois nouveaux codes, à la suite de ceux de la v23", () => {
    expect(AGENT_ACTION_REFUSAL_CODES).toEqual([
      "invalid_action",
      "unknown_agent",
      "unknown_office",
      "depth_exceeded",
      "budget_exhausted",
      "source_inactive",
      "unavailable",
      "unknown_workflow",
      "workflow_not_launchable",
      "task_not_launchable",
    ]);
    expect(isAgentActionRefusalCode("unknown_workflow")).toBe(true);
    expect(isAgentActionRefusalCode("workflow_run_active")).toBe(false);
  });

  it("les nouveaux refus sont définitifs ; un workflow créé ou lancé conclut la demande", () => {
    for (const code of [
      "unknown_workflow",
      "workflow_not_launchable",
      "task_not_launchable",
    ] as const) {
      expect(isFinalAgentActionOutcome({ status: "refused", code, message: "refus" })).toBe(true);
    }
    expect(
      isFinalAgentActionOutcome({
        status: "done",
        result: { kind: "create_workflow", workflowId: "w1" },
      }),
    ).toBe(true);
    expect(
      isFinalAgentActionOutcome({
        status: "done",
        result: {
          kind: "start_workflow",
          taskId: "t2",
          runId: "r1",
          workflowId: "w1",
          agentId: "a2",
        },
      }),
    ).toBe(true);
  });
});

describe("agentActionProtocolVersion (#213)", () => {
  it("une création de tâche simple reste une action v23", () => {
    expect(agentActionProtocolVersion({ kind: "create_task", title: "Écrire les tests" })).toBe(
      AGENT_ACTIONS_PROTOCOL_VERSION,
    );
  });

  it("une création de tâche lancée dans un workflow exige la v24", () => {
    expect(
      agentActionProtocolVersion({ kind: "create_task", title: "Livrer", workflowId: "w1" }),
    ).toBe(AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION);
  });

  it("créer ou lancer un workflow exige la v24", () => {
    expect(
      agentActionProtocolVersion({
        kind: "create_workflow",
        name: "Revue",
        description: "",
        steps: [
          {
            id: "dev",
            type: "work",
            title: "Développer",
            instructions: "Code",
            agentId: "a2",
            next: { kind: "end" },
          },
        ],
        startStepId: "dev",
        maxLoops: DEFAULT_MAX_LOOPS,
      }),
    ).toBe(AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION);
    expect(
      agentActionProtocolVersion({ kind: "start_workflow", workflowId: "w1", taskId: "t2" }),
    ).toBe(AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION);
  });
});
