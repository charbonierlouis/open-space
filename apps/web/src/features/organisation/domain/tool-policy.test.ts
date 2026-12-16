import { CAPABILITY_TOOLS, READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  checkCapabilities,
  capabilityLevelsOf,
  allowedLevelsFor,
  checkCapabilityLevels,
  forbiddenCapabilities,
  hasAnyCapability,
  isToolForbiddenForAgent,
  toolPolicyFor,
  toolPolicyForLevels,
  type CapabilityLevels,
} from "./tool-policy";

describe("toolPolicyFor : outils dérivés des capacités cochées (#69)", () => {
  it("lecture seule : outils de lecture auto-approuvés, rien à demander", () => {
    expect(toolPolicyFor(["read"])).toEqual({
      allowedTools: [...READ_ONLY_TOOLS],
      requestableTools: [],
      toolApproval: "auto_read_only",
    });
  });

  it("modifier, web, commandes : les outils de la règle partagée, à demander", () => {
    const policy = toolPolicyFor(["read", "edit", "web", "commands"]);
    expect(policy.allowedTools).toEqual([...READ_ONLY_TOOLS]);
    expect(policy.requestableTools).toEqual([
      ...CAPABILITY_TOOLS.edit,
      ...CAPABILITY_TOOLS.web,
      ...CAPABILITY_TOOLS.commands,
    ]);
    expect(policy.toolApproval).toBe("ask_always");
  });

  it("une capacité décochée n'ajoute aucun de ses outils", () => {
    const { requestableTools } = toolPolicyFor(["read", "commands"]);
    for (const tool of [...CAPABILITY_TOOLS.edit, ...CAPABILITY_TOOLS.web]) {
      expect(requestableTools).not.toContain(tool);
    }
    expect(requestableTools).toEqual([...CAPABILITY_TOOLS.commands]);
  });

  it("sans lecture : rien n'est auto-approuvé et la lecture n'est pas permise", () => {
    expect(toolPolicyFor(["commands"])).toEqual({
      allowedTools: [],
      requestableTools: [...CAPABILITY_TOOLS.commands],
      toolApproval: "ask_always",
    });
  });
});

describe("forbiddenCapabilities : ce qui s'affiche « Jamais »", () => {
  it("liste, dans l'ordre d'affichage, les capacités non cochées", () => {
    expect(forbiddenCapabilities(["read"])).toEqual(["edit", "web", "commands"]);
    expect(forbiddenCapabilities(["commands", "read"])).toEqual(["edit", "web"]);
    expect(forbiddenCapabilities(["read", "edit", "web", "commands"])).toEqual([]);
  });
});

describe("isToolForbiddenForAgent : outil interdit à un agent, règle du shared kernel (#69)", () => {
  const reader = {
    id: "a1",
    allowedTools: [...READ_ONLY_TOOLS],
    requestableTools: [] as string[],
    toolApproval: "auto_read_only" as const,
  };
  const developer = {
    ...reader,
    id: "a2",
    requestableTools: ["Edit", "Bash"],
    toolApproval: "ask_always" as const,
  };
  const legacy = { id: "a3", allowedTools: ["Read"], toolApproval: "ask_always" as const };
  const roster = { o1: [reader], o2: [developer, legacy] };

  it("un outil hors des outils permis est interdit, dans n'importe quel bureau", () => {
    expect(isToolForbiddenForAgent(roster, "a1", "Bash")).toBe(true);
    expect(isToolForbiddenForAgent(roster, "a2", "WebFetch")).toBe(true);
  });

  it("un outil permis ne l'est pas", () => {
    expect(isToolForbiddenForAgent(roster, "a1", "Read")).toBe(false);
    expect(isToolForbiddenForAgent(roster, "a2", "Bash")).toBe(false);
  });

  it.each(["ToolSearch", "TodoWrite", "Skill", "ListMcpResourcesTool", "ReadMcpResourceTool"])(
    "l'outil de fonctionnement %s n'est jamais interdit : la demande est montrée normalement",
    (tool) => {
      expect(isToolForbiddenForAgent(roster, "a1", tool)).toBe(false);
    },
  );

  it("un outil MCP n'est jamais interdit", () => {
    expect(isToolForbiddenForAgent(roster, "a1", "mcp__github__search")).toBe(false);
  });

  it("agent inconnu ou sans liste (créé avant #69) : rien n'est interdit", () => {
    expect(isToolForbiddenForAgent(roster, "a3", "Bash")).toBe(false);
    expect(isToolForbiddenForAgent(roster, "inconnu", "Bash")).toBe(false);
  });
});

describe("checkCapabilities : validation unique, embauche et restriction (#185)", () => {
  it("accepte des capacités connues, rendues dans l'ordre d'affichage", () => {
    expect(checkCapabilities(["commands", "read"])).toEqual({
      ok: true,
      value: ["read", "commands"],
    });
  });

  it("refuse une liste vide : au moins une capacité", () => {
    expect(checkCapabilities([])).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "capabilities" },
    });
  });

  it("refuse une capacité inconnue et un doublon, en citant les identifiants de l'API", () => {
    for (const bad of [
      ["read", "teleport"],
      ["web", "web"],
    ]) {
      const result = checkCapabilities(bad);
      expect(result).toMatchObject({ ok: false, error: { field: "capabilities" } });
      expect(!result.ok && result.error.message).toMatch(/read, edit, web, commands/);
    }
  });
});

const levels = (overrides: Partial<CapabilityLevels> = {}): CapabilityLevels => ({
  read: "auto",
  edit: "never",
  web: "never",
  commands: "never",
  ...overrides,
});

describe("toolPolicyForLevels : outils dérivés d'un niveau par capacité", () => {
  it("auto : les outils de la capacité sont exécutés sans demande", () => {
    const policy = toolPolicyForLevels(levels({ edit: "auto", commands: "auto" }));
    expect(policy.allowedTools).toEqual([
      ...READ_ONLY_TOOLS,
      ...CAPABILITY_TOOLS.edit,
      ...CAPABILITY_TOOLS.commands,
    ]);
    expect(policy.requestableTools).toEqual([]);
  });

  it("ask : les outils se demandent ; never : nulle part", () => {
    const policy = toolPolicyForLevels(levels({ edit: "ask", web: "ask" }));
    expect(policy.allowedTools).toEqual([...READ_ONLY_TOOLS]);
    expect(policy.requestableTools).toEqual([...CAPABILITY_TOOLS.edit, ...CAPABILITY_TOOLS.web]);
  });

  it("auto_read_only seulement si la lecture est automatique et que rien d'autre ne se demande", () => {
    expect(toolPolicyForLevels(levels()).toolApproval).toBe("auto_read_only");
    expect(toolPolicyForLevels(levels({ edit: "auto" })).toolApproval).toBe("auto_read_only");
    expect(toolPolicyForLevels(levels({ edit: "ask" })).toolApproval).toBe("ask_always");
    expect(toolPolicyForLevels(levels({ read: "ask" })).toolApproval).toBe("ask_always");
    expect(toolPolicyForLevels(levels({ read: "never", edit: "auto" })).toolApproval).toBe(
      "ask_always",
    );
  });

  it("l'embauche par capacités donne le même résultat qu'avant (lecture auto, le reste demandé)", () => {
    expect(toolPolicyFor(["read", "edit", "commands"])).toEqual(
      toolPolicyForLevels(levels({ edit: "ask", commands: "ask" })),
    );
    expect(toolPolicyFor(["edit"])).toEqual(
      toolPolicyForLevels(levels({ read: "never", edit: "ask" })),
    );
  });
});

describe("capabilityLevelsOf : relit les niveaux d'un agent restreint", () => {
  it("est l'inverse de toolPolicyForLevels", () => {
    const cases: CapabilityLevels[] = [
      levels(),
      levels({ edit: "auto", web: "ask", commands: "auto" }),
      levels({ read: "ask", edit: "ask" }),
      levels({ read: "never", commands: "ask" }),
    ];
    for (const expected of cases) {
      expect(capabilityLevelsOf(toolPolicyForLevels(expected))).toEqual(expected);
    }
  });

  it("la lecture est automatique en auto_read_only même hors allowedTools", () => {
    expect(
      capabilityLevelsOf({
        allowedTools: [],
        requestableTools: [],
        toolApproval: "auto_read_only",
      }),
    ).toEqual(levels());
  });
});

describe("checkCapabilityLevels : validation des niveaux", () => {
  it("accepte un niveau valide par capacité", () => {
    expect(
      checkCapabilityLevels({ read: "auto", edit: "ask", web: "never", commands: "auto" }),
    ).toEqual({ ok: true, value: { read: "auto", edit: "ask", web: "never", commands: "auto" } });
  });

  it("refuse web en automatique", () => {
    expect(checkCapabilityLevels({ ...levels(), web: "auto" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "levels.web" },
    });
  });

  it("refuse un niveau inconnu, manquant, ou une capacité inconnue", () => {
    expect(checkCapabilityLevels({ ...levels(), edit: "always" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "levels.edit" },
    });
    const missing: Record<string, unknown> = { ...levels() };
    delete missing.commands;
    expect(checkCapabilityLevels(missing)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "levels.commands" },
    });
    expect(checkCapabilityLevels({ ...levels(), teleport: "ask" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "levels" },
    });
  });

  it("refuse de tout mettre sur Jamais : au moins une capacité", () => {
    expect(
      checkCapabilityLevels({ read: "never", edit: "never", web: "never", commands: "never" }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "levels" } });
  });
});

describe("allowedLevelsFor : niveaux proposés par capacité (#203)", () => {
  it("le web n'est jamais automatique, les autres capacités ont les trois niveaux", () => {
    expect(allowedLevelsFor("web")).toEqual(["never", "ask"]);
    for (const capability of ["read", "edit", "commands"] as const) {
      expect(allowedLevelsFor(capability)).toEqual(["never", "ask", "auto"]);
    }
  });
});

describe("hasAnyCapability et messages en français (#203)", () => {
  it("hasAnyCapability : vrai dès qu'une capacité n'est pas « never »", () => {
    expect(hasAnyCapability(levels({ read: "never", edit: "ask" }))).toBe(true);
    expect(
      hasAnyCapability({ read: "never", edit: "never", web: "never", commands: "never" }),
    ).toBe(false);
  });

  it("les messages disent Jamais / Vous demande avant / Automatique, pas les identifiants", () => {
    const unknown = checkCapabilityLevels({ ...levels(), edit: "always" });
    expect(!unknown.ok && unknown.error.message).toBe(
      "Choisissez un niveau parmi : Jamais, Vous demande avant, Automatique.",
    );
    const web = checkCapabilityLevels({ ...levels(), web: "auto" });
    expect(!web.ok && web.error.message).toBe(
      "Le niveau « Automatique » n'est pas permis pour la capacité « web ».",
    );
    const none = checkCapabilityLevels({
      read: "never",
      edit: "never",
      web: "never",
      commands: "never",
    });
    expect(!none.ok && none.error.message).toBe(
      "Gardez au moins une capacité autre que « Jamais ».",
    );
  });
});
