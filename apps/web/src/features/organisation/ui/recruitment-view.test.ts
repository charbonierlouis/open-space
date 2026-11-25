import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import {
  agencyAvailability,
  defaultOfficeChoice,
  describeHireFailure,
  hireSuccessMessage,
  officeChoices,
  profileCard,
} from "./recruitment-view";

const offices = [
  officeFixture({ id: "a", name: "Alpha", seats: 3 }),
  officeFixture({ id: "b", name: "Beta", seats: 4 }),
  officeFixture({ id: "c", name: "Gamma", seats: 3 }),
];
const fill = (officeId: string, count: number) =>
  Array.from({ length: count }, (_, n) => agentFixture({ id: `${officeId}${n}`, officeId }));
const roster = { a: fill("a", 3), b: fill("b", 1), c: [] };

describe("profileCard", () => {
  it("présente nom, rôle, description, modèle par défaut et couleur du profil", () => {
    const profile = RECRUITMENT_CATALOGUE[0]!;
    const card = profileCard(profile);
    expect(card).toMatchObject({
      id: profile.id,
      name: profile.draft.name,
      role: profile.draft.role,
      description: profile.description,
      color: profile.draft.appearance.color,
      model: "Modèle par défaut",
    });
  });

  it("distingue les outils exécutés sans demande de ceux soumis à approbation", () => {
    const front = profileCard(RECRUITMENT_CATALOGUE[0]!);
    expect(front.tools.find((tool) => tool.name === "Read")).toEqual({
      name: "Read",
      needsApproval: false,
    });
    for (const name of ["Edit", "Write", "Bash"]) {
      expect(front.tools.find((tool) => tool.name === name)).toEqual({ name, needsApproval: true });
    }
    const reviewer = profileCard(RECRUITMENT_CATALOGUE[2]!);
    expect(reviewer.tools.every((tool) => !tool.needsApproval)).toBe(true);
  });

  it("affiche un identifiant de modèle tel quel", () => {
    const profile = RECRUITMENT_CATALOGUE[0]!;
    const card = profileCard({ ...profile, draft: { ...profile.draft, model: "claude-x" } });
    expect(card.model).toBe("claude-x");
  });
});

describe("officeChoices", () => {
  it("liste les bureaux avec leurs postes libres, les pleins étant désactivés", () => {
    expect(officeChoices(offices, roster)).toEqual([
      { id: "a", name: "Alpha", freeSeats: 0, full: true, label: "Alpha · complet" },
      { id: "b", name: "Beta", freeSeats: 3, full: false, label: "Beta · 3 postes libres" },
      { id: "c", name: "Gamma", freeSeats: 3, full: false, label: "Gamma · 3 postes libres" },
    ]);
  });

  it("accorde « 1 poste libre » au singulier et tolère un bureau absent du roster", () => {
    const choices = officeChoices([offices[0]!], { a: fill("a", 2) });
    expect(choices[0]?.label).toBe("Alpha · 1 poste libre");
    expect(officeChoices([offices[0]!], {})[0]?.freeSeats).toBe(3);
  });
});

describe("defaultOfficeChoice", () => {
  const choices = officeChoices(offices, roster);

  it("présélectionne le bureau ciblé s'il a de la place", () => {
    expect(defaultOfficeChoice(choices, "c")).toBe("c");
  });
  it("sinon le premier bureau avec de la place", () => {
    expect(defaultOfficeChoice(choices, "a")).toBe("b");
    expect(defaultOfficeChoice(choices, null)).toBe("b");
    expect(defaultOfficeChoice(choices, "inconnu")).toBe("b");
  });
  it("aucun si tous sont pleins ou s'il n'y a pas de bureau", () => {
    expect(defaultOfficeChoice([choices[0]!], null)).toBeNull();
    expect(defaultOfficeChoice([], null)).toBeNull();
  });
});

describe("describeHireFailure", () => {
  it("affiche le message de l'API tel quel (dont office_full)", () => {
    expect(describeHireFailure({ kind: "rejected", code: "office_full", message: "Plein." })).toBe(
      "Plein.",
    );
  });
  it("explique un échec « indisponible » sans affirmer que rien n'a été fait", () => {
    const message = describeHireFailure({ kind: "unavailable" });
    expect(message).toMatch(/Données indisponibles/);
    expect(message).toMatch(/peut-être/);
  });
  it("explique « données pas prêtes », profil inconnu", () => {
    expect(describeHireFailure({ kind: "not_ready" })).toMatch(/réessayez/);
    expect(describeHireFailure({ kind: "unknown_profile" })).toMatch(/profil/i);
  });
});

describe("hireSuccessMessage", () => {
  it("annonce le nom réellement donné et le bureau", () => {
    expect(hireSuccessMessage("Camille (2)", "Alpha")).toBe(
      "Camille (2) a rejoint le bureau « Alpha ».",
    );
  });
});

describe("agencyAvailability", () => {
  it("est ouverte quand les données sont prêtes", () => {
    expect(agencyAvailability("ready")).toEqual({ enabled: true, message: null });
  });
  it("est désactivée pendant le chargement", () => {
    const view = agencyAvailability("loading");
    expect(view.enabled).toBe(false);
    expect(view.message).toMatch(/chargement/i);
  });
  it("est désactivée avec un message quand l'API est indisponible", () => {
    const view = agencyAvailability("unavailable");
    expect(view.enabled).toBe(false);
    expect(view.message).toMatch(/indisponible/i);
  });
});
