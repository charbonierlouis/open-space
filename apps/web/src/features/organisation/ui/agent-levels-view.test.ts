import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import {
  capabilityLevelsOf,
  toolPolicyForLevels,
  type CapabilityLevels,
} from "../domain/tool-policy";
import {
  autoWarnings,
  describeSetPermissionsFailure,
  isDirty,
  levelOptions,
  levelRows,
  permissionsSavedMessage,
  saveBlockedReason,
  withLevel,
} from "./agent-levels-view";

const asking: CapabilityLevels = { read: "auto", edit: "ask", web: "never", commands: "ask" };
const ada = agentFixture({ name: "Ada", ...toolPolicyForLevels(asking) });

describe("agent-levels-view : régler les droits d'un agent restreint (#203)", () => {
  it("propose Jamais / Vous demande avant / Automatique, sans Automatique pour le web", () => {
    expect(levelOptions("commands").map((o) => o.label)).toEqual([
      "Jamais",
      "Vous demande avant",
      "Automatique",
    ]);
    expect(levelOptions("web").map((o) => o.label)).toEqual(["Jamais", "Vous demande avant"]);
  });

  it("une ligne par capacité, avec le libellé et le niveau du brouillon", () => {
    const rows = levelRows(asking);
    expect(rows.map((r) => [r.label, r.level])).toEqual([
      ["Lire vos fichiers", "auto"],
      ["Modifier vos fichiers", "ask"],
      ["Consulter des sites web", "never"],
      ["Lancer des commandes", "ask"],
    ]);
  });

  it("withLevel change un seul niveau sans toucher aux autres", () => {
    expect(withLevel(asking, "commands", "auto")).toEqual({ ...asking, commands: "auto" });
  });

  it("isDirty : faux tant que le brouillon égale les droits de l'agent", () => {
    expect(isDirty(ada, capabilityLevelsOf(ada))).toBe(false);
    expect(isDirty(ada, withLevel(asking, "edit", "never"))).toBe(true);
  });

  it("avertit d'un passage en automatique de edit / commands, en nommant l'agent", () => {
    expect(autoWarnings(ada, asking)).toEqual([]);
    expect(autoWarnings(ada, withLevel(asking, "commands", "auto"))).toEqual([
      "Ada lancera des commandes sans vous demander.",
    ]);
    expect(
      autoWarnings(ada, withLevel(withLevel(asking, "commands", "auto"), "edit", "auto")),
    ).toEqual([
      "Ada modifiera vos fichiers sans vous demander.",
      "Ada lancera des commandes sans vous demander.",
    ]);
  });

  it("pas d'avertissement pour la lecture automatique ni pour un automatique déjà enregistré", () => {
    const saved = agentFixture({
      name: "Ada",
      ...toolPolicyForLevels({ ...asking, commands: "auto" }),
    });
    expect(autoWarnings(saved, capabilityLevelsOf(saved))).toEqual([]);
    expect(autoWarnings(ada, withLevel(asking, "read", "auto"))).toEqual([]);
  });

  it("refuse d'enregistrer si tout est Jamais, avec la raison", () => {
    const none: CapabilityLevels = {
      read: "never",
      edit: "never",
      web: "never",
      commands: "never",
    };
    expect(saveBlockedReason(none)).toMatch(/au moins une capacité/);
    expect(saveBlockedReason(asking)).toBeNull();
  });

  it("confirmation : s'applique à la prochaine tâche", () => {
    const message = permissionsSavedMessage("Ada");
    expect(message).toContain("Ada");
    expect(message).toMatch(/prochaine tâche/);
  });

  it("traduit chaque refus en texte", () => {
    const d = (f: Parameters<typeof describeSetPermissionsFailure>[0]) =>
      describeSetPermissionsFailure(f, "Ada");
    expect(d({ kind: "invalid", errors: { "levels.web": "Pas permis." } })).toBe("Pas permis.");
    expect(d({ kind: "unavailable" })).toMatch(/n'a pas répondu/);
    expect(d({ kind: "not_ready" })).toMatch(/\S/);
    expect(d({ kind: "rejected", code: "ceo_locked", message: "x" })).toMatch(/CEO/);
    expect(d({ kind: "rejected", code: "agent_not_restricted", message: "x" })).toMatch(
      /restreind/i,
    );
    expect(d({ kind: "rejected", code: "not_found", message: "x" })).toContain("Ada");
    expect(d({ kind: "rejected", code: "autre", message: "Message serveur" })).toBe(
      "Message serveur",
    );
  });
});
