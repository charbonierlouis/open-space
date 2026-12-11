import { AGENT_CAPABILITIES } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { CAPABILITY_LABELS } from "./capability-labels";
import { CAPABILITY_CHOICES } from "./custom-agent-form-view";

describe("CAPABILITY_LABELS : une seule table de libellés des capacités", () => {
  it("donne un libellé à chaque capacité, au même vocabulaire partout", () => {
    expect(AGENT_CAPABILITIES.map((capability) => CAPABILITY_LABELS[capability])).toEqual([
      "Lire vos fichiers",
      "Modifier vos fichiers",
      "Consulter des sites web",
      "Lancer des commandes",
    ]);
  });

  it("le formulaire de création reprend la même table", () => {
    for (const choice of CAPABILITY_CHOICES) {
      expect(choice.label).toBe(CAPABILITY_LABELS[choice.id]);
    }
  });
});
