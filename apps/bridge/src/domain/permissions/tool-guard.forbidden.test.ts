import { FORBIDDEN_TOOL_MESSAGE, forbiddenToolDenial } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  decideToolUse,
  outsideWorkspaceDenial,
  type ToolGuardFacts,
  type ToolPolicy,
} from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const readOnlyAgent: ToolPolicy = {
  allowedTools: ["Read", "Grep"],
  requestableTools: [],
  toolApproval: "ask_always",
};

describe("decideToolUse : outils interdits (#69)", () => {
  it("le refus porte la cause « forbidden » et le message commun, sans nom d'outil", () => {
    expect(decideToolUse(readOnlyAgent, "Write", safe)).toEqual({
      decision: "deny",
      cause: "forbidden",
      reason: FORBIDDEN_TOOL_MESSAGE,
    });
  });

  it("refuse définitivement un outil hors des outils permis, même demandé en `ask`", () => {
    expect(decideToolUse(readOnlyAgent, "Write", safe)).toEqual(forbiddenToolDenial());
    expect(decideToolUse(readOnlyAgent, "Bash", safe)).toEqual(forbiddenToolDenial());
    expect(decideToolUse(readOnlyAgent, "Agent", safe)).toEqual(forbiddenToolDenial());
  });

  it("refuse même un outil futur ou inconnu (fermé par défaut)", () => {
    expect(decideToolUse(readOnlyAgent, "OutilDeLaVersionSuivante", safe).decision).toBe("deny");
  });

  it("un outil que l'agent peut demander reste soumis à l'utilisateur", () => {
    const policy = { ...readOnlyAgent, requestableTools: ["Write"] };
    expect(decideToolUse(policy, "Write", safe)).toEqual({ decision: "ask" });
  });

  it("un outil auto-approuvé reste exécuté sans demande", () => {
    expect(decideToolUse(readOnlyAgent, "Read", safe)).toEqual({ decision: "none" });
  });

  it("la lecture seule est permise en auto_read_only même avec une liste vide", () => {
    const policy: ToolPolicy = {
      allowedTools: [],
      requestableTools: [],
      toolApproval: "auto_read_only",
    };
    expect(decideToolUse(policy, "Glob", safe)).toEqual({ decision: "none" });
    expect(decideToolUse(policy, "WebFetch", safe).decision).toBe("deny");
  });

  it("liste absente : comportement d'avant la v18 (tout outil non listé est demandé)", () => {
    const policy: ToolPolicy = { allowedTools: ["Read"], toolApproval: "ask_always" };
    expect(decideToolUse(policy, "Bash", safe)).toEqual({ decision: "ask" });
  });

  it("le refus passe avant l'écriture d'un fichier auto-exécuté (jamais de demande)", () => {
    expect(
      decideToolUse(readOnlyAgent, "Write", {
        confinementDenial: null,
        writesAutoExecutedFile: true,
      }),
    ).toEqual(forbiddenToolDenial());
  });

  it("l'écriture d'un fichier auto-exécuté demande toujours pour un outil permis", () => {
    const policy = { ...readOnlyAgent, allowedTools: ["Write"] };
    expect(
      decideToolUse(policy, "Write", { confinementDenial: null, writesAutoExecutedFile: true }),
    ).toEqual({ decision: "ask" });
  });

  it("le confinement passe avant le refus d'outil interdit", () => {
    const denial = outsideWorkspaceDenial("Write");
    expect(
      decideToolUse(readOnlyAgent, "Write", {
        confinementDenial: denial,
        writesAutoExecutedFile: false,
      }),
    ).toBe(denial);
  });

  it("les outils MCP ne sont pas concernés (gouvernés par task.assign.tools)", () => {
    expect(decideToolUse(readOnlyAgent, "mcp__github__create_issue", safe)).toEqual({
      decision: "ask",
    });
  });

  it("les outils internes et du navigateur gardent leurs règles", () => {
    const withBrowser = { ...readOnlyAgent, browser: true };
    expect(decideToolUse(withBrowser, "mcp__open_space_browser__navigate", safe)).toEqual({
      decision: "none",
    });
    expect(
      decideToolUse(readOnlyAgent, "mcp__open_space_deliverables__declare_deliverable", safe),
    ).toEqual({ decision: "none" });
    expect(decideToolUse(readOnlyAgent, "AskUserQuestion", safe)).toMatchObject({
      decision: "deny",
      reason: expect.stringContaining("interface"),
    });
  });

  it("les outils de fonctionnement du bridge ne sont pas interdits", () => {
    expect(decideToolUse(readOnlyAgent, "TodoWrite", safe).decision).not.toBe("deny");
    expect(decideToolUse(readOnlyAgent, "ToolSearch", safe).decision).not.toBe("deny");
  });
});
