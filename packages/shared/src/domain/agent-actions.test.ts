/**
 * Actions d'organisation d'un agent (#212, protocole v23) : outils `list_team` / `create_task` du
 * serveur interne `open_space_organisation`, toujours exécutés sans demande, et règles communes au
 * site et au bridge (profondeur de délégation, budget, codes de refus, réponse définitive).
 */
import { describe, expect, it } from "vitest";
import {
  AGENT_ACTION_KINDS,
  AGENT_ACTION_REFUSAL_CODES,
  AGENT_ACTION_REQUEST_ID_PATTERN,
  AGENT_ACTION_TIMEOUT_MS,
  CREATE_TASK_TOOL,
  LIST_TEAM_TOOL,
  MAX_AGENT_ACTION_INPUT_BYTES,
  MAX_AGENT_ACTION_MESSAGE_LENGTH,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_DELEGATION_DEPTH,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_OFFICES,
  MAX_ORGANISATION_TEAM,
  MAX_TASK_TITLE_LENGTH,
  MAX_TASKS_CREATED_PER_TASK,
  ORGANISATION_MCP_SERVER_NAME,
  ORGANISATION_TOOLS,
  SILENT_ORGANISATION_TOOLS,
  TOOL_ID_PATTERN,
  alwaysAllowTargetOf,
  canCreateAgentTasks,
  isInternalMcpServerName,
  mcpServerOfTool,
  isAgentActionKind,
  isAgentActionRefusalCode,
  isFinalAgentActionOutcome,
  isForbiddenTool,
  isSilentOperatingTool,
  isSilentOrganisationTool,
} from "./index";

const LIST_TEAM = "mcp__open_space_organisation__list_team";
const CREATE_TASK = "mcp__open_space_organisation__create_task";

describe("serveur et outils d'organisation (#212)", () => {
  it("nom de serveur réservé : jamais un identifiant de connecteur", () => {
    expect(ORGANISATION_MCP_SERVER_NAME).toBe("open_space_organisation");
    expect(TOOL_ID_PATTERN.test(ORGANISATION_MCP_SERVER_NAME)).toBe(false);
  });

  it("outils des tâches (v23) : lecture de l'équipe et création d'une tâche, en tête du catalogue", () => {
    expect(LIST_TEAM_TOOL).toBe("list_team");
    expect(CREATE_TASK_TOOL).toBe("create_task");
    expect(ORGANISATION_TOOLS.slice(0, 2)).toEqual(["list_team", "create_task"]);
  });

  it("outils silencieux : noms complets du serveur d'organisation, un par outil", () => {
    expect(SILENT_ORGANISATION_TOOLS.slice(0, 2)).toEqual([LIST_TEAM, CREATE_TASK]);
    expect(SILENT_ORGANISATION_TOOLS).toHaveLength(ORGANISATION_TOOLS.length);
  });
});

describe("isSilentOrganisationTool (#212)", () => {
  it("vrai pour list_team et create_task du serveur d'organisation", () => {
    expect(isSilentOrganisationTool(LIST_TEAM)).toBe(true);
    expect(isSilentOrganisationTool(CREATE_TASK)).toBe(true);
  });

  it("faux pour tout autre nom : autre outil, autre serveur, casse, nom nu", () => {
    expect(isSilentOrganisationTool("mcp__open_space_organisation__delete_task")).toBe(false);
    expect(isSilentOrganisationTool("mcp__open_space_organisation__")).toBe(false);
    expect(isSilentOrganisationTool("mcp__open_space_ceo__list_team")).toBe(false);
    expect(isSilentOrganisationTool("mcp__organisation__create_task")).toBe(false);
    expect(isSilentOrganisationTool("mcp__open_space_organisation__Create_Task")).toBe(false);
    expect(isSilentOrganisationTool("create_task")).toBe(false);
    expect(isSilentOrganisationTool(`${CREATE_TASK} `)).toBe(false);
    expect(isSilentOrganisationTool("ToolSearch")).toBe(false);
  });

  it("ni outil de fonctionnement, ni outil interdit, ni cible de « Toujours autoriser »", () => {
    const strictest = {
      allowedTools: [],
      requestableTools: [],
      toolApproval: "ask_always" as const,
    };
    for (const tool of SILENT_ORGANISATION_TOOLS) {
      expect(isSilentOperatingTool(tool)).toBe(false);
      expect(isForbiddenTool(tool, strictest)).toBe(false);
      expect(isInternalMcpServerName(mcpServerOfTool(tool) ?? "")).toBe(true);
      expect(alwaysAllowTargetOf(tool, { title: "x" })).toBeUndefined();
    }
  });
});

describe("garde-fous partagés (#212)", () => {
  it("bornes décidées sur l'issue", () => {
    expect(MAX_DELEGATION_DEPTH).toBe(2);
    expect(MAX_TASKS_CREATED_PER_TASK).toBe(5);
    expect(MAX_TASK_TITLE_LENGTH).toBe(200);
    expect(MAX_AGENT_TASK_DESCRIPTION_LENGTH).toBe(4_000);
    expect(MAX_ORGANISATION_TEAM).toBe(100);
    expect(MAX_ORGANISATION_OFFICES).toBe(100);
    expect(MAX_ORGANISATION_FIELD_LENGTH).toBe(255);
    expect(MAX_AGENT_ACTION_INPUT_BYTES).toBe(16 * 1024);
    expect(MAX_AGENT_ACTION_MESSAGE_LENGTH).toBe(500);
    expect(AGENT_ACTION_TIMEOUT_MS).toBe(30_000);
  });

  it("identifiant de demande : jeton opaque, sans espace ni séparateur", () => {
    expect(AGENT_ACTION_REQUEST_ID_PATTERN.test("6f1c2b1e-9a3d-4c55-8e0f-1b2c3d4e5f60")).toBe(true);
    expect(AGENT_ACTION_REQUEST_ID_PATTERN.test("")).toBe(false);
    expect(AGENT_ACTION_REQUEST_ID_PATTERN.test("a b")).toBe(false);
    expect(AGENT_ACTION_REQUEST_ID_PATTERN.test("a/b")).toBe(false);
    expect(AGENT_ACTION_REQUEST_ID_PATTERN.test("x".repeat(65))).toBe(false);
  });
});

describe("canCreateAgentTasks (#212)", () => {
  it("outils ouverts sous la profondeur maximale avec un budget restant", () => {
    expect(canCreateAgentTasks(0, MAX_TASKS_CREATED_PER_TASK)).toBe(true);
    expect(canCreateAgentTasks(MAX_DELEGATION_DEPTH - 1, 1)).toBe(true);
  });

  it("fermés à la profondeur maximale (une tâche de profondeur 2 n'a pas create_task)", () => {
    expect(canCreateAgentTasks(MAX_DELEGATION_DEPTH, 5)).toBe(false);
    expect(canCreateAgentTasks(MAX_DELEGATION_DEPTH + 1, 5)).toBe(false);
  });

  it("fermés quand le budget est épuisé", () => {
    expect(canCreateAgentTasks(0, 0)).toBe(false);
  });

  it("valeurs hors du contrat refusées : négatives, non entières, budget trop grand", () => {
    expect(canCreateAgentTasks(-1, 5)).toBe(false);
    expect(canCreateAgentTasks(0.5, 5)).toBe(false);
    expect(canCreateAgentTasks(0, 2.5)).toBe(false);
    expect(canCreateAgentTasks(0, MAX_TASKS_CREATED_PER_TASK + 1)).toBe(false);
    expect(canCreateAgentTasks(Number.NaN, 5)).toBe(false);
    expect(canCreateAgentTasks(0, Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("sortes d'action et codes de refus (#212)", () => {
  it("la création de tâche (v23) reste une sorte d'action", () => {
    expect(AGENT_ACTION_KINDS).toContain("create_task");
    expect(isAgentActionKind("create_task")).toBe(true);
    expect(isAgentActionKind("delete_task")).toBe(false);
    expect(isAgentActionKind(undefined)).toBe(false);
    expect(isAgentActionKind({ kind: "create_task" })).toBe(false);
  });

  it("codes de refus fermés, gardés pour une valeur non fiable", () => {
    expect(AGENT_ACTION_REFUSAL_CODES.slice(0, 7)).toEqual([
      "invalid_action",
      "unknown_agent",
      "unknown_office",
      "depth_exceeded",
      "budget_exhausted",
      "source_inactive",
      "unavailable",
    ]);
    for (const code of AGENT_ACTION_REFUSAL_CODES)
      expect(isAgentActionRefusalCode(code)).toBe(true);
    expect(isAgentActionRefusalCode("timeout")).toBe(false);
    expect(isAgentActionRefusalCode("constructor")).toBe(false);
    expect(isAgentActionRefusalCode(null)).toBe(false);
  });
});

describe("isFinalAgentActionOutcome (#212)", () => {
  it("une tâche créée conclut la demande", () => {
    expect(
      isFinalAgentActionOutcome({
        status: "done",
        result: { kind: "create_task", taskId: "t2", taskStatus: "todo", officeId: "o1" },
      }),
    ).toBe(true);
  });

  it("un refus du serveur conclut la demande", () => {
    for (const code of AGENT_ACTION_REFUSAL_CODES.filter((c) => c !== "unavailable")) {
      expect(isFinalAgentActionOutcome({ status: "refused", code, message: "refus" })).toBe(true);
    }
  });

  it("« unavailable » (onglet sans serveur) n'est pas définitif : un autre onglet peut réussir", () => {
    expect(
      isFinalAgentActionOutcome({ status: "refused", code: "unavailable", message: "hors ligne" }),
    ).toBe(false);
  });
});
