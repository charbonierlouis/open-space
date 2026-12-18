import {
  CREATE_WORKFLOW_TOOL,
  LIST_WORKFLOWS_TOOL,
  ORGANISATION_MCP_SERVER_NAME,
  START_WORKFLOW_TOOL,
  silentOrganisationTools,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const full = (tool: string) => `mcp__${ORGANISATION_MCP_SERVER_NAME}__${tool}`;
const WORKFLOW_TOOLS = [LIST_WORKFLOWS_TOOL, CREATE_WORKFLOW_TOOL, START_WORKFLOW_TOOL].map(full);

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  organisation: true,
  organisationWorkflows: true,
  ...over,
});

describe("garde — outils de workflows (#213)", () => {
  it.each(WORKFLOW_TOOLS)("%s : jamais de demande si la session a reçu les workflows", (tool) => {
    expect(decideToolUse(policy(), tool, safe)).toEqual({ decision: "none" });
    expect(decideToolUse(policy({ toolApproval: "auto_read_only" }), tool, safe)).toEqual({
      decision: "none",
    });
  });

  it.each(WORKFLOW_TOOLS)("%s : demandé comme avant sans le contexte des workflows", (tool) => {
    expect(decideToolUse(policy({ organisationWorkflows: false }), tool, safe)).toEqual({
      decision: "ask",
    });
    const tasksOnly: ToolPolicy = {
      allowedTools: [],
      toolApproval: "ask_always",
      organisation: true,
    };
    expect(decideToolUse(tasksOnly, tool, safe)).toEqual({ decision: "ask" });
  });

  it.each(WORKFLOW_TOOLS)(
    "%s : demandé sans contexte d'organisation, même avec workflows",
    (tool) => {
      expect(decideToolUse(policy({ organisation: false }), tool, safe)).toEqual({
        decision: "ask",
      });
    },
  );

  it("les outils des tâches restent silencieux sans le contexte des workflows", () => {
    for (const tool of silentOrganisationTools({ workflows: false })) {
      expect(decideToolUse(policy({ organisationWorkflows: false }), tool, safe)).toEqual({
        decision: "none",
      });
    }
  });

  it("n'ouvre pas les autres outils du serveur", () => {
    expect(decideToolUse(policy(), full("delete_workflow"), safe)).toEqual({ decision: "ask" });
  });
});
