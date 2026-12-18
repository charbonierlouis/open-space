import { SILENT_ORGANISATION_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const LIST_TEAM = "mcp__open_space_organisation__list_team";
const CREATE_TASK = "mcp__open_space_organisation__create_task";

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  organisation: true,
  organisationWorkflows: true,
  ...over,
});

describe("garde — outils d'organisation (#212)", () => {
  it.each(SILENT_ORGANISATION_TOOLS)("%s : jamais de demande, session avec contexte", (tool) => {
    expect(decideToolUse(policy(), tool, safe)).toEqual({ decision: "none" });
  });

  it("quels que soient toolApproval, allowedTools, outils demandables, connecteurs et skills", () => {
    const strict = policy({
      toolApproval: "ask_always",
      allowedTools: [],
      requestableTools: [],
      connectorIds: ["github"],
      connectorLevels: { github: "never" },
      skills: ["revue"],
      skillLevels: { revue: "never" },
    });
    expect(decideToolUse(strict, CREATE_TASK, safe)).toEqual({ decision: "none" });
    expect(decideToolUse(strict, LIST_TEAM, safe)).toEqual({ decision: "none" });
    expect(decideToolUse(policy({ toolApproval: "auto_read_only" }), CREATE_TASK, safe)).toEqual({
      decision: "none",
    });
  });

  it("sans le contexte d'organisation, l'outil n'est pas autorisé d'office (même nom)", () => {
    expect(decideToolUse(policy({ organisation: false }), CREATE_TASK, safe)).toEqual({
      decision: "ask",
    });
    const without: ToolPolicy = { allowedTools: [], toolApproval: "ask_always" };
    expect(decideToolUse(without, LIST_TEAM, safe)).toEqual({ decision: "ask" });
  });

  it("n'ouvre pas les autres outils du même serveur ni un serveur homonyme", () => {
    expect(decideToolUse(policy(), "mcp__open_space_organisation__delete_all", safe)).toEqual({
      decision: "ask",
    });
    expect(decideToolUse(policy(), "mcp__open_space_organisation_x__create_task", safe)).toEqual({
      decision: "ask",
    });
  });

  it("le refus de confinement l'emporte toujours", () => {
    const denial = { decision: "deny", reason: "hors dossier" } as const;
    expect(
      decideToolUse(policy(), CREATE_TASK, {
        confinementDenial: denial,
        writesAutoExecutedFile: false,
      }),
    ).toBe(denial);
  });
});
