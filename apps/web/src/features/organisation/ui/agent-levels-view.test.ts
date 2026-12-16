import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import {
  capabilityLevelsOf,
  toolPolicyForLevels,
  type CapabilityLevels,
} from "../domain/tool-policy";
import {
  levelWarnings,
  describeSetPermissionsFailure,
  isDirty,
  levelOptions,
  levelRows,
  permissionsSavedMessage,
  rebaseLevels,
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

  it("avertit d'un passage en automatique de edit / commands, en nommant l'agent et la capacité", () => {
    expect(levelWarnings(ada, asking)).toEqual([]);
    expect(levelWarnings(ada, withLevel(asking, "commands", "auto"))).toEqual([
      {
        capability: "commands",
        message:
          "Ada lancera des commandes sans vous demander, avec tous vos droits, y compris hors du dossier du projet (une commande peut aussi modifier vos fichiers).",
      },
    ]);
    expect(
      levelWarnings(ada, withLevel(withLevel(asking, "commands", "auto"), "edit", "auto")).map(
        (w) => [w.capability, w.message.slice(0, 40)],
      ),
    ).toEqual([
      ["edit", "Ada modifiera vos fichiers sans vous dem"],
      ["commands", "Ada lancera des commandes sans vous "],
    ]);
  });

  it("pas d'avertissement pour la lecture automatique ni pour un automatique déjà enregistré", () => {
    const saved = agentFixture({
      name: "Ada",
      ...toolPolicyForLevels({ ...asking, commands: "auto" }),
    });
    expect(levelWarnings(saved, capabilityLevelsOf(saved))).toEqual([]);
    expect(levelWarnings(ada, withLevel(asking, "read", "auto"))).toEqual([]);
  });

  it("avertit doucement (sans interdire) si la lecture est refusée alors qu'on peut modifier", () => {
    const warning = {
      capability: "read",
      message: "Sans lecture, Ada risque de ne pas pouvoir modifier vos fichiers.",
    };
    expect(levelWarnings(ada, withLevel(asking, "read", "never"))).toEqual([warning]);
    expect(levelWarnings(ada, withLevel(withLevel(asking, "read", "never"), "edit", "auto"))).toEqual(
      expect.arrayContaining([warning]),
    );
    const noEdit = withLevel(withLevel(asking, "read", "never"), "edit", "never");
    expect(levelWarnings(ada, noEdit)).toEqual([]);
  });

  it("rebaseLevels : une relecture garde les niveaux touchés et met à jour les autres", () => {
    const base = asking;
    const draft = withLevel(base, "edit", "never"); // touché
    const reread = agentFixture({
      name: "Ada",
      ...toolPolicyForLevels({ ...base, commands: "auto", edit: "auto" }),
    });
    expect(rebaseLevels(base, draft, reread)).toEqual({ ...base, edit: "never", commands: "auto" });
    expect(rebaseLevels(base, base, reread)).toEqual(capabilityLevelsOf(reread));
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

  it("confirmation : la session en cours garde ses droits, les suivantes utilisent les nouveaux", () => {
    const message = permissionsSavedMessage("Ada");
    expect(message).toContain("Ada");
    expect(message).toMatch(/session en cours garde les siens/);
    expect(message).toMatch(/prochaines étapes et tâches/);
  });

  it("traduit chaque refus en texte", () => {
    const d = (f: Parameters<typeof describeSetPermissionsFailure>[0]) =>
      describeSetPermissionsFailure(f, "Ada");
    expect(d({ kind: "invalid", errors: { changes: "Pas permis." } })).toBe("Pas permis.");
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
