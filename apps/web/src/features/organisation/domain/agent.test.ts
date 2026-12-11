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
  setAgentToolAccess,
  updateAgent,
  type Agent,
  type AgentDraft,
} from "./agent";

const draft: AgentDraft = {
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "Tu es Ada.",
  allowedTools: ["Read", "Grep"],
  toolApproval: "auto_read_only",
  model: "",
  appearance: { color: "#AABBCC" },
};

const standardOffice = (id: string) => ({ id, kind: "standard" as const });

const hired = (): Agent => {
  const result = hireAgent({ id: "agent-1", now: 10 }, draft, standardOffice("office-1"));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const refused = (override: Partial<AgentDraft>) =>
  hireAgent({ id: "a", now: 1 }, { ...draft, ...override }, null);

describe("hireAgent", () => {
  it("crée un agent normalisé", () => {
    expect(hired()).toEqual({
      id: "agent-1",
      kind: "hired",
      name: "Ada",
      role: "Développeuse",
      systemPrompt: "Tu es Ada.",
      allowedTools: ["Read", "Grep"],
      toolApproval: "auto_read_only",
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

  it("retire les doublons d'outils en conservant l'ordre", () => {
    expect(refused({ allowedTools: ["Read", "Grep", "Read"] })).toMatchObject({
      ok: true,
      value: { allowedTools: ["Read", "Grep"] },
    });
  });

  it("accepte un outil MCP dont le serveur contient un tiret", () => {
    expect(
      refused({ allowedTools: ["mcp__my-server__search", "mcp__a-b-c__do-it", "Read"] }),
    ).toMatchObject({
      ok: true,
      value: { allowedTools: ["mcp__my-server__search", "mcp__a-b-c__do-it", "Read"] },
    });
  });

  it.each(["-Read", "--help", "-", "a b", "Read,Write", "Bash(*)", "mcp__s__t;rm"])(
    "refuse le nom d'outil %j (tiret en tête, espace, règle)",
    (tool) => {
      expect(refused({ allowedTools: [tool] })).toMatchObject({
        ok: false,
        error: { field: "allowedTools" },
      });
    },
  );

  it("conserve la liste des outils à demander, sans doublon ; `[]` n'est pas « absente » (#69)", () => {
    expect(refused({ requestableTools: ["Edit", "Bash", "Edit"] })).toMatchObject({
      ok: true,
      value: { requestableTools: ["Edit", "Bash"] },
    });
    expect(refused({ requestableTools: [] })).toMatchObject({
      ok: true,
      value: { requestableTools: [] },
    });
    const absent = refused({});
    expect(absent.ok && "requestableTools" in absent.value).toBe(false);
  });

  it.each([
    ["nom invalide", ["Bash(*)"]],
    ["nom vide", [""]],
    ["tiret en tête", ["--help"]],
    ["65 outils", Array.from({ length: 65 }, (_, i) => `T${i}`)],
    ["nom de 129 caractères", ["a".repeat(129)]],
  ])("refuse des outils à demander invalides : %s", (_name, requestableTools) => {
    expect(refused({ requestableTools })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "requestableTools" },
    });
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
    ["outil avec règle", { allowedTools: ["Bash(*)"] }, "allowedTools"],
    ["outil vide", { allowedTools: [""] }, "allowedTools"],
    ["65 outils", { allowedTools: Array.from({ length: 65 }, (_, i) => `T${i}`) }, "allowedTools"],
    ["politique inconnue", { toolApproval: "yolo" as never }, "toolApproval"],
    ["politique absente", { toolApproval: undefined as never }, "toolApproval"],
    ["modèle commençant par un tiret", { model: "--help" }, "model"],
    ["modèle de 101 caractères", { model: "a".repeat(101) }, "model"],
    ["identifiant complet de modèle", { model: "modele-hors-liste" }, "model"],
    ["alias inconnu", { model: "gpt" }, "model"],
    ["couleur sans dièse", { appearance: { color: "aabbcc" } }, "appearance.color"],
    ["couleur courte", { appearance: { color: "#abc" } }, "appearance.color"],
  ])("refuse : %s", (_name, override, field) => {
    expect(refused(override)).toMatchObject({ ok: false, error: { code: "invalid", field } });
  });

  it("accepte 64 outils distincts, un alias et le modèle par défaut", () => {
    expect(refused({ allowedTools: Array.from({ length: 64 }, (_, i) => `T${i}`) }).ok).toBe(true);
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
    expect(updateAgent(hired(), { allowedTools: ["a b"] }, 99).ok).toBe(false);
  });

  it("modifie tous les champs d'un coup", () => {
    const result = updateAgent(hired(), { ...draft, name: "Bob", model: "opus" }, 5);
    expect(result).toMatchObject({ ok: true, value: { name: "Bob", model: "opus" } });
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
        allowedTools: [],
        toolApproval: "ask_always",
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
