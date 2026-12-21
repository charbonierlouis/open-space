import { describe, expect, it } from "vitest";
import { toolPolicyFor } from "./tool-policy";
import { agentFixture } from "../../../testing/organisation-fixtures";
import {
  agentChangesFrom,
  checkAgentChanges,
  hireAgent,
  isUnrestrictedAgent,
  moveAgent,
  restrictAgent,
  setAgentPermissions,
  setAgentToolAccess,
  updateAgent,
  type Agent,
  type AgentHire,
} from "./agent";

const draft: AgentHire = {
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "Tu es Ada.",
  capabilities: ["read"],
  model: "",
  appearance: { color: "#AABBCC" },
};

const standardOffice = (id: string) => ({ id, kind: "standard" as const });

const hired = (): Agent => {
  const result = hireAgent({ id: "agent-1", now: 10 }, draft, standardOffice("office-1"));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const refused = (override: Partial<AgentHire>) =>
  hireAgent({ id: "a", now: 1 }, { ...draft, ...override }, null);

describe("hireAgent", () => {
  it("crée un agent normalisé", () => {
    expect(hired()).toEqual({
      id: "agent-1",
      kind: "hired",
      profileId: null,
      name: "Ada",
      role: "Développeuse",
      systemPrompt: "Tu es Ada.",
      ...toolPolicyFor(["read"]),
      model: "",
      officeId: "office-1",
      appearance: { color: "#aabbcc" },
      toolAccess: { mode: "inherit" },
      createdAt: 10,
      updatedAt: 10,
    });
  });

  it("accepte un agent sans bureau", () => {
    expect(hireAgent({ id: "a", now: 1 }, draft, null)).toMatchObject({
      ok: true,
      value: { officeId: null },
    });
  });

  it("rogne nom, rôle et modèle ; ne rogne pas le prompt système", () => {
    const result = refused({
      name: "  Ada ",
      role: " Dev ",
      model: " opus ",
      systemPrompt: "  garde les espaces  ",
    });
    expect(result).toMatchObject({
      ok: true,
      value: { name: "Ada", role: "Dev", model: "opus", systemPrompt: "  garde les espaces  " },
    });
  });

  it("les permissions viennent des capacités, par toolPolicyFor : toujours restreint", () => {
    for (const capabilities of [["read"], ["read", "edit", "commands"], ["web"]]) {
      const result = refused({ capabilities });
      expect(result).toMatchObject({
        ok: true,
        value: toolPolicyFor(capabilities as never),
      });
      expect(result.ok && result.value.requestableTools).toBeDefined();
      expect(result.ok && isUnrestrictedAgent(result.value)).toBe(false);
    }
  });

  it("refuse l'absence de capacités, une liste vide, une capacité inconnue ou en double", () => {
    expect(refused({ capabilities: undefined as never })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "capabilities" },
    });
    for (const capabilities of [[], ["teleport"], ["read", "read"]]) {
      expect(refused({ capabilities })).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "capabilities" },
      });
    }
  });

  it("ignore des listes d'outils brutes glissées dans la demande", () => {
    const sneaky = { ...draft, allowedTools: ["Bash"], requestableTools: [] } as AgentHire;
    const result = hireAgent({ id: "a", now: 1 }, sneaky, null);
    expect(result).toMatchObject({ ok: true, value: toolPolicyFor(["read"]) });
  });

  it("accepte un prompt vide et un prompt de 20 000 caractères", () => {
    expect(refused({ systemPrompt: "" }).ok).toBe(true);
    expect(refused({ systemPrompt: "x".repeat(20_000) }).ok).toBe(true);
  });

  it.each([
    ["nom vide", { name: " " }, "name"],
    ["nom trop long", { name: "x".repeat(81) }, "name"],
    ["rôle vide", { role: "" }, "role"],
    ["rôle trop long", { role: "x".repeat(81) }, "role"],
    ["prompt trop long", { systemPrompt: "x".repeat(20_001) }, "systemPrompt"],
    ["modèle commençant par un tiret", { model: "--help" }, "model"],
    ["modèle de 101 caractères", { model: "a".repeat(101) }, "model"],
    ["identifiant complet de modèle", { model: "modele-hors-liste" }, "model"],
    ["alias inconnu", { model: "gpt" }, "model"],
    ["couleur sans dièse", { appearance: { color: "aabbcc" } }, "appearance.color"],
    ["couleur courte", { appearance: { color: "#abc" } }, "appearance.color"],
  ])("refuse : %s", (_name, override, field) => {
    expect(refused(override)).toMatchObject({ ok: false, error: { code: "invalid", field } });
  });

  it("accepte un alias et le modèle par défaut", () => {
    expect(refused({ model: "haiku" }).ok).toBe(true);
    expect(refused({ model: "" }).ok).toBe(true);
  });
});

describe("updateAgent", () => {
  it("modifie les champs fournis seulement", () => {
    const result = updateAgent(hired(), { role: "Lead", appearance: { color: "#FFFFFF" } }, 99);
    expect(result).toMatchObject({
      ok: true,
      value: {
        name: "Ada",
        role: "Lead",
        appearance: { color: "#ffffff" },
        createdAt: 10,
        updatedAt: 99,
      },
    });
  });

  it("applique les mêmes invariants", () => {
    expect(updateAgent(hired(), { name: "" }, 99)).toMatchObject({
      ok: false,
      error: { field: "name" },
    });
    expect(updateAgent(hired(), { model: "gpt" }, 99).ok).toBe(false);
  });

  it("modifie tous les champs d'un coup", () => {
    const result = updateAgent(
      hired(),
      {
        name: "Bob",
        role: "Dev",
        systemPrompt: "x",
        model: "opus",
        appearance: { color: "#000000" },
        toolApproval: "auto_read_only",
      },
      5,
    );
    expect(result).toMatchObject({ ok: true, value: { name: "Bob", model: "opus" } });
  });

  it("ne change jamais les outils : des listes brutes glissées sont ignorées", () => {
    const sneaky = { allowedTools: ["Bash"], requestableTools: undefined, name: "Bob" };
    const result = updateAgent(hired(), sneaky as never, 5);
    expect(result).toMatchObject({
      ok: true,
      value: { name: "Bob", ...toolPolicyFor(["read"]) },
    });
  });
});

describe("updateAgent : toolApproval (la politique découle des capacités d'un agent restreint)", () => {
  it("refuse de changer la politique d'un agent restreint (invalid, champ toolApproval), agent intact", () => {
    const restricted = hired();
    expect(updateAgent(restricted, { toolApproval: "ask_always" }, 99)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "toolApproval" },
    });
  });

  it("accepte la valeur identique à l'actuelle (no-op) pour un agent restreint", () => {
    const result = updateAgent(hired(), { toolApproval: "auto_read_only", name: "Bob" }, 99);
    expect(result).toMatchObject({
      ok: true,
      value: { name: "Bob", toolApproval: "auto_read_only" },
    });
  });

  it("change la politique d'un agent non restreint (d'avant #69)", () => {
    const legacy = agentFixture({ toolApproval: "auto_read_only" });
    expect(updateAgent(legacy, { toolApproval: "ask_always" }, 99)).toMatchObject({
      ok: true,
      value: { toolApproval: "ask_always" },
    });
  });

  it("refuse de passer en auto_read_only un agent restreint qui demande des outils (sens dangereux)", () => {
    const web = hireAgent({ id: "w", now: 1 }, { ...draft, capabilities: ["web"] }, null);
    if (!web.ok) throw new Error(web.error.message);
    expect(web.value).toMatchObject({ allowedTools: [], toolApproval: "ask_always" });
    expect(updateAgent(web.value, { toolApproval: "auto_read_only" }, 99)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "toolApproval" },
    });
  });

  it("refuse une politique inconnue", () => {
    expect(updateAgent(agentFixture(), { toolApproval: "yolo" as never }, 99)).toMatchObject({
      ok: false,
      error: { field: "toolApproval" },
    });
  });
});

describe("updateAgent : modèle", () => {
  it("refuse un identifiant complet en écriture", () => {
    expect(updateAgent(hired(), { model: "modele-hors-liste" }, 9)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "model" },
    });
  });

  it("ne réécrit jamais un modèle déjà enregistré quand il n'est pas modifié", () => {
    const legacy = { ...hired(), model: "modele-hors-liste" };
    const result = updateAgent(legacy, { name: "Bob" }, 9);
    expect(result).toMatchObject({ ok: true, value: { name: "Bob", model: "modele-hors-liste" } });
  });

  it("remplace un modèle personnalisé par un choix", () => {
    const legacy = { ...hired(), model: "modele-hors-liste" };
    expect(updateAgent(legacy, { model: "opus" }, 9)).toMatchObject({
      ok: true,
      value: { model: "opus" },
    });
  });
});

describe("moveAgent", () => {
  it("change de bureau et met à jour updatedAt", () => {
    expect(moveAgent(hired(), standardOffice("office-2"), 50)).toMatchObject({
      ok: true,
      value: { officeId: "office-2", updatedAt: 50 },
    });
    expect(moveAgent(hired(), null, 50)).toMatchObject({ ok: true, value: { officeId: null } });
  });

  it("refuse de déplacer le CEO, vers un bureau ou vers aucun", () => {
    const ceo = { ...agentFixture(), kind: "ceo" as const };
    expect(moveAgent(ceo, standardOffice("office-2"), 50)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
    expect(moveAgent(ceo, null, 50)).toMatchObject({ ok: false, error: { code: "ceo_locked" } });
  });

  it("refuse d'envoyer un agent dans le bureau du CEO", () => {
    expect(moveAgent(hired(), { id: "ceo-office", kind: "ceo" }, 50)).toMatchObject({
      ok: false,
      error: { code: "ceo_office_no_hiring" },
    });
  });
});

describe("checkAgentChanges (modifier un agent depuis la fiche)", () => {
  it("normalise les champs fournis et ignore les autres", () => {
    expect(
      checkAgentChanges({
        name: "  Rose ",
        role: " Relectrice ",
        systemPrompt: "  Sois brève.  ",
        toolApproval: "ask_always",
        appearance: { color: "#3B82F6" },
      }),
    ).toEqual({
      ok: true,
      value: {
        name: "Rose",
        role: "Relectrice",
        systemPrompt: "  Sois brève.  ",
        toolApproval: "ask_always",
        appearance: { color: "#3b82f6" },
      },
    });
  });

  it("ne renvoie que les champs fournis", () => {
    expect(checkAgentChanges({ name: "Rose" })).toEqual({ ok: true, value: { name: "Rose" } });
  });

  it("n'expose ni les outils ni le modèle : ils ne sont jamais renvoyés", () => {
    const changes = { name: "Rose", allowedTools: ["Bash"], model: "x" } as never;
    expect(checkAgentChanges(changes)).toEqual({ ok: true, value: { name: "Rose" } });
  });

  it("signale toutes les erreurs, champ par champ, en français", () => {
    const result = checkAgentChanges({
      name: " ",
      role: "x".repeat(81),
      systemPrompt: "x".repeat(20_001),
      toolApproval: "tout" as never,
      appearance: { color: "bleu" },
    });
    if (result.ok) throw new Error("refus attendu");
    expect(Object.keys(result.error).sort()).toEqual([
      "color",
      "name",
      "role",
      "systemPrompt",
      "toolApproval",
    ]);
    expect(result.error.name).toBe("Ce champ doit contenir de 1 à 80 caractères.");
    expect(result.error.systemPrompt).toBe(
      "Les consignes ne doivent pas dépasser 20000 caractères.",
    );
    expect(Object.values(result.error).join(" ")).not.toMatch(/prompt|systemPrompt|toolApproval/i);
  });

  it("accepte des consignes vides (rien n'est ajouté au prompt système)", () => {
    expect(checkAgentChanges({ systemPrompt: "" })).toEqual({
      ok: true,
      value: { systemPrompt: "" },
    });
  });

  it("refuse une modification vide, sauf quand l'agent change aussi de bureau", () => {
    expect(checkAgentChanges({})).toEqual({
      ok: false,
      error: { changes: "Aucune modification à enregistrer." },
    });
    expect(checkAgentChanges({}, { moving: true })).toEqual({ ok: true, value: {} });
  });
});

describe("agentChangesFrom (ce qu'une saisie change vraiment)", () => {
  const edit = () => ({
    name: "Ada",
    role: "Développeuse",
    color: "#aabbcc",
    toolApproval: "auto_read_only" as const,
    systemPrompt: "Tu es Ada.",
  });

  it("ne change rien quand la saisie est celle de l'agent", () => {
    expect(agentChangesFrom(hired(), edit())).toEqual({});
  });

  it("un espace autour du prénom ou du métier, ou une couleur en majuscules, n'est pas une modification", () => {
    expect(
      agentChangesFrom(hired(), {
        ...edit(),
        name: "  Ada ",
        role: "Développeuse ",
        color: "#AABBCC",
      }),
    ).toEqual({});
  });

  it("ne garde que les champs modifiés", () => {
    expect(
      agentChangesFrom(hired(), {
        ...edit(),
        name: "Rose",
        color: "#ec4899",
        toolApproval: "ask_always",
        systemPrompt: "",
      }),
    ).toEqual({
      name: "Rose",
      appearance: { color: "#ec4899" },
      toolApproval: "ask_always",
      systemPrompt: "",
    });
  });

  it("un prénom vidé est une modification (le domaine la refusera)", () => {
    expect(agentChangesFrom(hired(), { ...edit(), name: "   " })).toEqual({ name: "   " });
  });
});

describe("agent CEO (#87)", () => {
  it("un agent embauché est de type hired", () => {
    const hired = hireAgent(
      { id: "a", now: 1 },
      {
        name: "Ada",
        role: "Dev",
        systemPrompt: "",
        capabilities: ["read"],
        model: "",
        appearance: { color: "#aabbcc" },
      },
      null,
    );
    expect(hired).toMatchObject({ ok: true, value: { kind: "hired" } });
  });

  it("refuse d'embaucher dans le bureau du CEO", () => {
    expect(hireAgent({ id: "a", now: 1 }, draft, { id: "ceo-office", kind: "ceo" })).toMatchObject({
      ok: false,
      error: { code: "ceo_office_no_hiring" },
    });
  });

  it("refuse de modifier le CEO", () => {
    const ceo = { ...agentFixture(), kind: "ceo" as const };
    expect(updateAgent(ceo, { name: "Autre" }, 2)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });
});

describe("accès aux outils d'un agent (#116)", () => {
  it("un agent embauché hérite de tous les outils de son bureau", () => {
    expect(hired().toolAccess).toEqual({ mode: "inherit" });
  });

  it("définit l'accès, et seul l'accès (horodatage mis à jour)", () => {
    const agent = hired();
    expect(setAgentToolAccess(agent, { mode: "explicit", toolIds: ["a"] }, ["a", "b"], 20)).toEqual(
      {
        ok: true,
        value: { ...agent, toolAccess: { mode: "explicit", toolIds: ["a"] }, updatedAt: 20 },
      },
    );
  });

  it("le CEO n'a aucun outil : accès verrouillé", () => {
    const ceo = { ...agentFixture(), kind: "ceo" as const };
    expect(setAgentToolAccess(ceo, { mode: "inherit" }, [], 2)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });

  it("refuse une sélection hors de celle du bureau (422), nommant l'outil", () => {
    const result = setAgentToolAccess(
      hired(),
      { mode: "explicit", toolIds: ["a", "c"] },
      ["a"],
      20,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    expect(!result.ok && result.error.message).toContain("c");
  });

  it("inherit passe toujours, même si le niveau supérieur est vide", () => {
    expect(setAgentToolAccess(hired(), { mode: "inherit" }, [], 20)).toMatchObject({ ok: true });
  });

  it("le refus du CEO (409) passe avant l'inclusion (422)", () => {
    const ceo = { ...agentFixture(), kind: "ceo" as const };
    expect(setAgentToolAccess(ceo, { mode: "explicit", toolIds: ["x"] }, [], 2)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });
});

describe("restrictAgent (agent d'avant #69)", () => {
  const legacy = (): Agent => agentFixture({ allowedTools: ["Read", "Edit", "Bash"] });

  it("la seule lecture : rien à demander, lecture sans demande, auto lecture seule", () => {
    const result = restrictAgent(legacy(), ["read"], 50);
    expect(result).toMatchObject({
      ok: true,
      value: {
        requestableTools: [],
        allowedTools: toolPolicyFor(["read"]).allowedTools,
        toolApproval: "auto_read_only",
        updatedAt: 50,
      },
    });
  });

  it("les capacités demandées se demandent toujours (ask_always), comme à l'embauche", () => {
    const result = restrictAgent(legacy(), ["read", "edit", "commands"], 50);
    expect(result).toMatchObject({
      ok: true,
      value: { toolApproval: "ask_always", allowedTools: toolPolicyFor(["read"]).allowedTools },
    });
    expect(result.ok && result.value.requestableTools?.length).toBeGreaterThan(0);
  });

  it("refuse une liste vide, comme à l'embauche : au moins une capacité (invalid)", () => {
    expect(restrictAgent(legacy(), [], 50)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "capabilities" },
    });
  });

  it("le refus de capacités cite les identifiants de l'API", () => {
    const result = restrictAgent(legacy(), ["teleport"], 50);
    expect(!result.ok && result.error.message).toMatch(/read, edit, web, commands/);
  });

  it("refuse un agent déjà restreint (409 agent_already_restricted)", () => {
    const restricted = agentFixture({ requestableTools: [] });
    expect(restrictAgent(restricted, ["read"], 50)).toMatchObject({
      ok: false,
      error: { code: "agent_already_restricted" },
    });
  });

  it("refuse une capacité inconnue et un doublon (invalid, champ capabilities)", () => {
    expect(restrictAgent(legacy(), ["read", "teleport"], 50)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "capabilities" },
    });
    expect(restrictAgent(legacy(), ["read", "read"], 50)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "capabilities" },
    });
  });

  it("refuse le CEO (ceo_locked)", () => {
    expect(restrictAgent(agentFixture({ kind: "ceo" }), ["read"], 50)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });
});

describe("isUnrestrictedAgent : agent d'avant #69, sans liste d'outils à demander (#185)", () => {
  it("un agent sans requestableTools n'est pas restreint", () => {
    expect(isUnrestrictedAgent(agentFixture())).toBe(true);
  });

  it("une liste vide est une restriction (rien à demander)", () => {
    expect(isUnrestrictedAgent(agentFixture({ requestableTools: [] }))).toBe(false);
  });

  it("le CEO n'est jamais « non restreint » : il n'a pas de fiche de permissions", () => {
    expect(isUnrestrictedAgent(agentFixture({ kind: "ceo" }))).toBe(false);
  });

  it("un agent restreint par restrictAgent ne l'est plus", () => {
    const restricted = restrictAgent(agentFixture(), ["read"], 5);
    expect(restricted.ok && isUnrestrictedAgent(restricted.value)).toBe(false);
  });
});

describe("setAgentPermissions (droits d'un agent restreint)", () => {
  const restricted = (): Agent => agentFixture({ ...toolPolicyFor(["read", "edit"]) });
  const all = { read: "auto", edit: "auto", web: "never", commands: "auto" } as const;

  it("pose la politique dérivée des niveaux et date la modification", () => {
    const result = setAgentPermissions(restricted(), all, 70);
    expect(result).toMatchObject({
      ok: true,
      value: { toolApproval: "auto_read_only", requestableTools: [], updatedAt: 70 },
    });
    expect(result.ok && result.value.allowedTools).toContain("Bash");
    expect(result.ok && result.value.allowedTools).toContain("Edit");
  });

  it("refuse le CEO (ceo_locked)", () => {
    expect(setAgentPermissions(agentFixture({ kind: "ceo" }), all, 70)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });

  it("refuse un agent non restreint : il passe par « Restreindre » (agent_not_restricted)", () => {
    expect(setAgentPermissions(agentFixture(), all, 70)).toMatchObject({
      ok: false,
      error: { code: "agent_not_restricted" },
    });
  });

  it("refuse des niveaux invalides (web automatique, tout sur Jamais)", () => {
    expect(setAgentPermissions(restricted(), { ...all, web: "auto" }, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "levels.web" },
    });
    expect(
      setAgentPermissions(
        restricted(),
        { read: "never", edit: "never", web: "never", commands: "never" },
        70,
      ),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "levels" } });
  });
});

describe("hireAgent : profil d'origine (#299)", () => {
  it("garde la trace du profil dont vient l'agent", () => {
    const result = hireAgent({ id: "a", now: 1 }, { ...draft, profileId: "designer" }, null);
    expect(result).toMatchObject({ ok: true, value: { profileId: "designer" } });
  });

  it("un agent sans profil (personnalisé, de départ) a profileId null", () => {
    expect(hireAgent({ id: "a", now: 1 }, draft, null)).toMatchObject({
      ok: true,
      value: { profileId: null },
    });
  });
});
