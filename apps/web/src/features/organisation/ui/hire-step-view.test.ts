import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { findRecruitmentProfile, profileCapabilities } from "../domain/recruitment-catalogue";
import {
  hireButtonLabel,
  hireStepTitle,
  installsLine,
  permissionReminder,
  preselectedOffice,
  seatChoices,
  selectedOffice,
} from "./hire-step-view";

const offices = [
  officeFixture({ id: "a", name: "Alpha", workingDirectory: "alpha", seats: 2 }),
  officeFixture({ id: "b", name: "Beta", workingDirectory: "beta", seats: 4 }),
  officeFixture({ id: "c", name: "Gamma", workingDirectory: "gamma", seats: 3 }),
];
const agent = (officeId: string, n: number, color: string) =>
  agentFixture({ id: `${officeId}${n}`, officeId, appearance: { color } });
const roster = {
  a: [agent("a", 0, "#111111"), agent("a", 1, "#222222")],
  b: [agent("b", 0, "#333333")],
  c: [],
};

describe("seatChoices : les bureaux en cartes radio avec pastilles de postes", () => {
  const choices = seatChoices(offices, roster);

  it("reprend nom et projet de chaque bureau, dans l'ordre", () => {
    expect(choices.map((choice) => [choice.id, choice.name, choice.project])).toEqual([
      ["a", "Alpha", "alpha"],
      ["b", "Beta", "beta"],
      ["c", "Gamma", "gamma"],
    ]);
  });

  it("une pastille par poste : occupés à la couleur de leur agent, libres en creux", () => {
    expect(choices[1]!.seats).toEqual([
      { kind: "taken", color: "#333333" },
      { kind: "free" },
      { kind: "free" },
      { kind: "free" },
    ]);
    expect(choices[2]!.seats).toEqual([{ kind: "free" }, { kind: "free" }, { kind: "free" }]);
  });

  it("un bureau complet est grisé (désactivé) et se dit « Complet »", () => {
    expect(choices[0]).toMatchObject({ full: true, freeLabel: "Complet", freeSeats: 0 });
    expect(choices[1]).toMatchObject({ full: false, freeLabel: "3 postes libres", freeSeats: 3 });
  });

  it("accorde « 1 poste libre » au singulier", () => {
    const [one] = seatChoices([offices[0]!], { a: [agent("a", 0, "#111111")] });
    expect(one!.freeLabel).toBe("1 poste libre");
  });

  it("tolère un bureau absent de la liste des agents et un effectif supérieur aux postes", () => {
    expect(seatChoices([offices[0]!], {})[0]!.seats).toHaveLength(2);
    const over = seatChoices([offices[0]!], {
      a: [agent("a", 0, "#111111"), agent("a", 1, "#222222"), agent("a", 2, "#333333")],
    })[0]!;
    expect(over.seats).toHaveLength(2);
    expect(over.full).toBe(true);
  });
});

describe("préselection du bureau", () => {
  const choices = seatChoices(offices, roster);

  it("présélectionne le bureau ciblé s'il a de la place", () => {
    expect(preselectedOffice(choices, "c")).toBe("c");
  });
  it("sinon le premier bureau avec de la place", () => {
    expect(preselectedOffice(choices, "a")).toBe("b");
    expect(preselectedOffice(choices, null)).toBe("b");
    expect(preselectedOffice(choices, "inconnu")).toBe("b");
  });
  it("aucun si tous sont pleins ou s'il n'y a pas de bureau", () => {
    expect(preselectedOffice([choices[0]!], null)).toBeNull();
    expect(preselectedOffice([], null)).toBeNull();
  });

  it("garde le choix de l'utilisateur tant que le bureau a de la place, sinon retombe sur la présélection", () => {
    expect(selectedOffice(choices, "c", null)).toBe("c");
    expect(selectedOffice(choices, "a", "c")).toBe("c");
    expect(selectedOffice(choices, "disparu", null)).toBe("b");
    expect(selectedOffice(choices, null, null)).toBe("b");
  });
});

describe("textes de l'étape « Où va travailler X ? »", () => {
  it("titre et ligne d'installation accordée selon le profil", () => {
    expect(hireStepTitle("Camille")).toBe("Où va travailler Camille ?");
    expect(installsLine("elle")).toBe("Elle s'installera au premier poste libre du bureau choisi.");
    expect(installsLine("il")).toBe("Il s'installera au premier poste libre du bureau choisi.");
  });

  it("bouton : prénom, bureau choisi, ou attente", () => {
    expect(hireButtonLabel("Camille", "Studio", false)).toBe("Embaucher Camille au Studio");
    expect(hireButtonLabel("Camille", null, false)).toBe("Embaucher Camille");
    expect(hireButtonLabel("Camille", "Studio", true)).toBe("Embauche en cours…");
  });
});

describe("permissionReminder : rien ne se fait sans accord, sans promettre ce que le profil ne fait pas", () => {
  const reminder = (id: string, name: string) =>
    permissionReminder(name, profileCapabilities(findRecruitmentProfile(id)!));

  it("modifier et commandes", () => {
    expect(reminder("frontend-developer", "Camille")).toBe(
      "Camille lèvera la main avant de modifier un fichier ou de lancer une commande : rien ne se fait sans votre accord.",
    );
  });
  it("modifier seulement", () => {
    expect(reminder("documentation-writer", "Dorothée")).toBe(
      "Dorothée lèvera la main avant de modifier un fichier : rien ne se fait sans votre accord.",
    );
  });
  it("commandes seulement", () => {
    expect(reminder("qa-tester", "Quentin")).toBe(
      "Quentin lèvera la main avant de lancer une commande : rien ne se fait sans votre accord.",
    );
  });
  it("lecture seule : ne promet pas de modifier", () => {
    const text = reminder("reviewer", "Rose");
    expect(text).toBe(
      "Rose lit votre projet sans rien modifier. Toute autre action demande d'abord votre accord : rien ne se fait sans votre accord.",
    );
    expect(text).not.toMatch(/lèvera la main/);
  });
});
