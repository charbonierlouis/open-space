import { describe, expect, it } from "vitest";
import { alwaysAllowOffer, type GrantAgent } from "./always-allow-view";

const LABELS = {
  read: "Lire vos fichiers",
  edit: "Modifier vos fichiers",
  web: "Consulter des sites web",
  commands: "Lancer des commandes",
} as const;

const restricted: GrantAgent = {
  name: "Ada",
  isCeo: false,
  restricted: true,
  capabilityLevels: { read: "auto", edit: "ask", web: "ask", commands: "ask" },
};
const unrestricted: GrantAgent = { ...restricted, restricted: false };
const ceo: GrantAgent = { ...restricted, isCeo: true };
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
    agent: restricted,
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

  it("agent non restreint : un connecteur est proposé (ses capacités ne le sont pas)", () => {
    expect(offer("mcp__atlassian__x", { agent: unrestricted })).not.toBeNull();
    expect(offer("Bash", { agent: unrestricted })).toBeNull();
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

  it.each(["WebFetch", "WebSearch"])("%s : jamais (le web n'est jamais automatique)", (tool) => {
    expect(offer(tool)).toBeNull();
  });

  it("capacité réglée sur « Jamais » : rien à proposer", () => {
    const agent = {
      ...restricted,
      capabilityLevels: { ...restricted.capabilityLevels, commands: "never" } as const,
    };
    expect(offer("Bash", { agent })).toBeNull();
  });

  it("CEO verrouillé : jamais, ni capacité ni connecteur", () => {
    expect(offer("Bash", { agent: ceo })).toBeNull();
    expect(offer("mcp__atlassian__x", { agent: ceo })).toBeNull();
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

  it("outil sans droit rattachable (ToolSearch, Agent…) : rien", () => {
    expect(offer("ToolSearch")).toBeNull();
    expect(offer("Agent")).toBeNull();
  });
});
