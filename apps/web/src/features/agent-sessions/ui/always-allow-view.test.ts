import { describe, expect, it } from "vitest";
import { alwaysAllowOffer, type GrantAgent, type GrantTarget } from "./always-allow-view";

const LABELS = {
  read: "Lire vos fichiers",
  edit: "Modifier vos fichiers",
  web: "Consulter des sites web",
  commands: "Lancer des commandes",
} as const;

// La règle (qui a droit à « Toujours autoriser ») est celle du domaine de l'Organisation, passée par
// la composition ; la vue ne garde que le texte et le cas du fichier auto-exécuté. Ici, un agent dont
// la règle ne connaît que ces outils.
const CAPABILITY_OF: Record<string, GrantTarget> = {
  Bash: { kind: "capability", capability: "commands" },
  Read: { kind: "capability", capability: "read" },
  Write: { kind: "capability", capability: "edit" },
  Edit: { kind: "capability", capability: "edit" },
  MultiEdit: { kind: "capability", capability: "edit" },
  NotebookEdit: { kind: "capability", capability: "edit" },
};
const targetOf = (tool: string, input?: unknown): GrantTarget | null => {
  if (tool === "Skill") {
    const skill = (input as { skill?: unknown } | undefined)?.skill;
    return typeof skill === "string" ? { kind: "skill", skill } : null;
  }
  const connector = /^mcp__([^_]+(?:-[^_]+)*)__.+/.exec(tool)?.[1];
  if (connector !== undefined) return { kind: "connector", connectorId: connector };
  return CAPABILITY_OF[tool] ?? null;
};
const agent: GrantAgent = { name: "Ada", target: targetOf };
const refusing: GrantAgent = { name: "Ada", target: () => null };
const TOOLS = [
  { id: "atlassian", kind: "connector", name: "Atlassian" },
  { id: "mon-plugin", kind: "plugin", name: "Plugin" },
];

const offer = (
  tool: string,
  overrides: Partial<Parameters<typeof alwaysAllowOffer>[0]> = {},
  input: unknown = {},
) =>
  alwaysAllowOffer({
    tool,
    input,
    agent,
    companyTools: TOOLS,
    capabilityLabels: LABELS,
    ...overrides,
  });

describe("alwaysAllowOffer : quand proposer « Toujours autoriser » (#207)", () => {
  it("outil d'un connecteur de l'entreprise : le connecteur, nommé par l'outil de l'entreprise", () => {
    expect(offer("mcp__atlassian__getJiraIssue")).toEqual({
      kind: "connector",
      connectorId: "atlassian",
      scope: "Connecteur Atlassian",
      announcement: "Connecteur Atlassian réglé sur Automatique",
      hint: "« Connecteur Atlassian » passera sur Automatique pour Ada.",
    });
  });

  it("connecteur inconnu de la liste : nommé par son identifiant", () => {
    expect(offer("mcp__jira__search")).toMatchObject({
      kind: "connector",
      connectorId: "jira",
      announcement: "Connecteur jira réglé sur Automatique",
    });
  });

  it("liste des outils pas encore chargée : le connecteur reste proposé, nommé par son identifiant", () => {
    expect(offer("mcp__atlassian__x", { companyTools: null })).toMatchObject({
      kind: "connector",
      announcement: "Connecteur atlassian réglé sur Automatique",
    });
  });

  it("serveur qui est un plugin de l'entreprise : pas de niveau, rien à proposer", () => {
    expect(offer("mcp__mon-plugin__run")).toBeNull();
  });

  it("outil de capacité d'un agent restreint : la capacité, libellée", () => {
    expect(offer("Bash")).toEqual({
      kind: "capability",
      capability: "commands",
      scope: "Lancer des commandes",
      announcement: "Lancer des commandes réglé sur Automatique",
      hint: "« Lancer des commandes » passera sur Automatique pour Ada.",
    });
    expect(offer("Write", {}, { file_path: "src/a.ts" })).toMatchObject({
      kind: "capability",
      capability: "edit",
    });
  });

  it.each(["WebFetch", "WebSearch", "ToolSearch", "Agent"])(
    "%s : aucun droit rattachable, rien",
    (tool) => {
      expect(offer(tool)).toBeNull();
    },
  );

  it("la règle du domaine refuse l'outil (CEO, connecteur ou capacité « Jamais », web, agent non restreint) : rien", () => {
    expect(offer("Bash", { agent: refusing })).toBeNull();
    expect(offer("mcp__atlassian__x", { agent: refusing })).toBeNull();
  });

  it("agent inconnu : rien", () => {
    expect(offer("Bash", { agent: null })).toBeNull();
    expect(offer("mcp__atlassian__x", { agent: null })).toBeNull();
  });

  it.each([
    ["Write", { file_path: ".vscode/tasks.json" }],
    ["Edit", { file_path: "/home/u/projet/.envrc" }],
    ["MultiEdit", { file_path: "C:\\projet\\.husky\\pre-commit" }],
    ["NotebookEdit", { notebook_path: ".idea/n.ipynb" }],
    ["Write", { path: ".devcontainer/devcontainer.json" }],
  ])("%s sur un fichier auto-exécuté : jamais proposé", (tool, input) => {
    expect(offer(tool, {}, input)).toBeNull();
  });

  it("un fichier ordinaire dont le nom ressemble n'est pas concerné", () => {
    expect(offer("Write", {}, { file_path: "src/vscode.ts" })).not.toBeNull();
  });
});

describe("alwaysAllowOffer : la skill d'un appel de Skill (#209)", () => {
  const skillOffer = (input: unknown, supported = true) =>
    offer("Skill", { skillLevelsSupported: supported }, input);

  it("proposée avec le nom de la skill et l'annonce « Skill <nom> réglée sur Automatique »", () => {
    expect(skillOffer({ skill: "jira-ticket-analysis" })).toEqual({
      kind: "skill",
      skill: "jira-ticket-analysis",
      scope: "Skill jira-ticket-analysis",
      announcement: "Skill jira-ticket-analysis réglée sur Automatique",
      hint: "« Skill jira-ticket-analysis » passera sur Automatique pour Ada.",
    });
  });

  it("absente quand le bridge négocié est antérieur à la v22", () => {
    expect(skillOffer({ skill: "jira-ticket-analysis" }, false)).toBeNull();
    expect(offer("Skill", {}, { skill: "jira-ticket-analysis" })).toBeNull();
  });

  it("absente si la règle du domaine refuse (skill Jamais, CEO, entrée sans skill)", () => {
    expect(
      offer("Skill", { agent: refusing, skillLevelsSupported: true }, { skill: "x" }),
    ).toBeNull();
    expect(skillOffer({})).toBeNull();
  });
});
