import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { CAPABILITY_LABELS } from "./capability-labels";
import {
  DEFAULT_RESTRICTION,
  continueBlockedReason,
  describeRestrictFailure,
  restrictActionLabel,
  restrictedMessage,
  restrictionConfirmation,
  restrictionRows,
  toggleCapability,
} from "./restrict-agent-view";

const ada = agentFixture({ name: "Ada" });

describe("restrict-agent-view : restreindre un agent d'avant #69 (#185)", () => {
  it("pré-coche uniquement la lecture (choix prudent)", () => {
    expect(DEFAULT_RESTRICTION).toEqual(["read"]);
  });

  it("l'action nomme l'agent", () => {
    expect(restrictActionLabel("Ada")).toBe("Restreindre Ada");
  });

  it("toggleCapability coche et décoche, dans l'ordre d'affichage", () => {
    expect(toggleCapability(["read"], "commands")).toEqual(["read", "commands"]);
    expect(toggleCapability(["read", "commands"], "edit")).toEqual(["read", "edit", "commands"]);
    expect(toggleCapability(["read", "edit"], "read")).toEqual(["edit"]);
    expect(toggleCapability(["read"], "read")).toEqual([]);
  });

  it("une ligne par capacité, avec les libellés de l'embauche et l'état en texte", () => {
    const rows = restrictionRows(ada, ["read", "commands"]);
    expect(rows.map((row) => [row.label, row.checked, row.status])).toEqual([
      [CAPABILITY_LABELS.read, true, "Automatique"],
      [CAPABILITY_LABELS.edit, false, "Jamais"],
      [CAPABILITY_LABELS.web, false, "Jamais"],
      [CAPABILITY_LABELS.commands, true, "Vous demande avant"],
    ]);
  });

  it("tout décoché : tout est « Jamais »", () => {
    expect(restrictionRows(ada, []).every((row) => row.status === "Jamais")).toBe(true);
  });

  it("la confirmation dit : définitif, et applicable tout de suite (refus d'office)", () => {
    const confirmation = restrictionConfirmation("Ada");
    expect(confirmation.title).toContain("Ada");
    const text = confirmation.consequences.join(" ");
    expect(text).toMatch(/définitiv/);
    expect(text).toContain(
      "S'applique tout de suite : ses prochaines demandes d'autorisation sont refusées d'office si elles sortent de ce choix.",
    );
    expect(text).not.toMatch(/prochaine tâche|déjà en cours/);
  });

  it("le message de succès nomme l'agent, sans accord au masculin ni promesse tardive", () => {
    expect(restrictedMessage("Ada")).toBe("Les permissions de Ada sont maintenant restreintes.");
  });

  it("« Continuer » est bloqué sans capacité, avec la raison en texte", () => {
    expect(continueBlockedReason([])).toMatch(/au moins une capacité/);
    expect(continueBlockedReason(["read"])).toBeNull();
  });

  it("décrit en texte chaque refus : déjà restreint, CEO, introuvable, invalide, panne, pas prêt", () => {
    const rejected = (code: string, message = "Message serveur.") =>
      describeRestrictFailure({ kind: "rejected", code, message }, "Ada");
    const stale = rejected("agent_already_restricted");
    expect(stale).toMatch(/déjà été restreintes/);
    expect(stale).toMatch(/autre onglet/);
    expect(stale).toMatch(/voici ce que Ada peut faire/);
    expect(rejected("ceo_locked")).toMatch(/CEO/);
    expect(rejected("not_found")).toMatch(/n'est plus dans l'équipe/);
    expect(rejected("invalid", "Capacités inconnues.")).toBe("Capacités inconnues.");
    expect(describeRestrictFailure({ kind: "unavailable" }, "Ada")).toMatch(/n'a pas répondu/);
    expect(describeRestrictFailure({ kind: "not_ready" }, "Ada").length).toBeGreaterThan(0);
  });
});
