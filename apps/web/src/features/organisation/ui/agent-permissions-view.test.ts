import { CAPABILITY_TOOLS, READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { toolPolicyFor } from "../domain/tool-policy";
import {
  OUTDATED_ASSISTANT_NOTICE,
  UNRESTRICTED_AGENT_NOTICE,
  agentPermissions,
  assistantRestrictsAtSource,
} from "./agent-permissions-view";

const agentOf = (capabilities: Parameters<typeof toolPolicyFor>[0]) =>
  agentFixture({ ...toolPolicyFor(capabilities) });
const statuses = (agent: ReturnType<typeof agentOf>) =>
  agentPermissions(agent)?.rows.map((row) => [row.capability, row.status]);

describe("agentPermissions : ce que la fiche d'un agent dit de ses permissions (#69)", () => {
  it("une capacité non cochée affiche « Jamais », la lecture « Automatique », le reste « Vous demande avant »", () => {
    expect(statuses(agentOf(["read", "commands"]))).toEqual([
      ["read", "Automatique"],
      ["edit", "Jamais"],
      ["web", "Jamais"],
      ["commands", "Vous demande avant"],
    ]);
  });

  it("lecture seule : tout le reste est « Jamais »", () => {
    expect(statuses(agentOf(["read"]))).toEqual([
      ["read", "Automatique"],
      ["edit", "Jamais"],
      ["web", "Jamais"],
      ["commands", "Jamais"],
    ]);
  });

  it("sans lecture cochée, la lecture est « Jamais »", () => {
    expect(statuses(agentOf(["edit"]))?.[0]).toEqual(["read", "Jamais"]);
  });

  it("l'état est dit en texte, avec un libellé en mots simples", () => {
    const rows = agentPermissions(agentOf(["read", "edit"]))!.rows;
    expect(rows.map((row) => row.label)).toEqual([
      "Lire vos fichiers",
      "Modifier vos fichiers",
      "Consulter des sites web",
      "Lancer des commandes",
    ]);
    expect(rows.every((row) => row.status.length > 0)).toBe(true);
  });

  it("un outil auto-approuvé hors lecture est « Automatique » (liste explicite de l'agent)", () => {
    const agent = agentFixture({
      allowedTools: [...READ_ONLY_TOOLS, ...CAPABILITY_TOOLS.web],
      requestableTools: [],
      toolApproval: "ask_always",
    });
    expect(agentPermissions(agent)!.rows.find((row) => row.capability === "web")!.status).toBe(
      "Automatique",
    );
  });

  it("un agent créé avant #69 (sans liste) n'affiche pas de « Jamais » qu'il ne tient pas", () => {
    const view = agentPermissions(agentFixture());
    expect(view).toEqual({ rows: [], notice: UNRESTRICTED_AGENT_NOTICE });
    expect(UNRESTRICTED_AGENT_NOTICE).toMatch(/pas restreint/);
    // Faux si ses outils autorisés contiennent déjà Edit ou Bash : on ne promet pas qu'il demande toujours.
    expect(UNRESTRICTED_AGENT_NOTICE).not.toMatch(/demande avant toute action/);
    expect(UNRESTRICTED_AGENT_NOTICE).toMatch(/sans vous demander/);
  });

  it("le CEO n'a aucune fiche de permissions", () => {
    expect(agentPermissions(agentFixture({ kind: "ceo", allowedTools: [] }))).toBeNull();
  });
});

describe("assistantRestrictsAtSource : le refus se fait-il à la source ?", () => {
  it("oui à partir de la version 18, ou si la version n'est pas connue (pas d'alarme sans raison)", () => {
    expect(assistantRestrictsAtSource(18)).toBe(true);
    expect(assistantRestrictsAtSource(19)).toBe(true);
    expect(assistantRestrictsAtSource(null)).toBe(true);
  });

  it("non pour un assistant plus ancien : le site refuse à sa place, la mise à jour fait refuser à la source", () => {
    expect(assistantRestrictsAtSource(17)).toBe(false);
    expect(assistantRestrictsAtSource(12)).toBe(false);
    expect(OUTDATED_ASSISTANT_NOTICE).toContain(
      "mettez à jour l'assistant pour que le refus se fasse à la source",
    );
  });
});
