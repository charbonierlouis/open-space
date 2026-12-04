import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { findRecruitmentProfile, profileCapabilities } from "../domain/recruitment-catalogue";
import {
  hireButtonLabel,
  hireButtonShortLabel,
  explicitChoice,
  hireStepEscape,
  hireStepTitle,
  installsLine,
  permissionReminder,
  preselectedOffice,
  seatChoices,
  seatNotice,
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

  it("projectLine : « Projet : x », ou « Aucun projet pour l'instant » sans projet", () => {
    const [withProject, without] = seatChoices(
      [offices[0]!, officeFixture({ id: "z", name: "Zéta", workingDirectory: "" })],
      roster,
    );
    expect(withProject!.projectLine).toBe("Projet : alpha");
    expect(without!.projectLine).toBe("Aucun projet pour l'instant");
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
    expect(choices[0]).toMatchObject({ full: true, freeLabel: "Complet" });
    expect(choices[1]).toMatchObject({ full: false, freeLabel: "3 postes libres" });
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
    expect(selectedOffice(choices, "disparu", "c")).toBe("c");
    expect(selectedOffice(choices, "disparu", null)).toBe("b");
    expect(selectedOffice(choices, null, null)).toBe("b");
  });
});

describe("textes de l'étape « Où va travailler X ? »", () => {
  it("titre et ligne d'installation accordée selon le profil", () => {
    expect(hireStepTitle("Camille")).toBe("Où va travailler Camille ?");
    expect(installsLine("elle")).toBe("Elle s'installera au premier poste libre du bureau choisi.");
    expect(installsLine("il")).toBe("Il s'installera au premier poste libre du bureau choisi.");
    expect(installsLine("neutre")).toBe(
      "Il ou elle s'installera au premier poste libre du bureau choisi.",
    );
  });

  it("bouton : prénom, bureau choisi, ou attente", () => {
    expect(hireButtonLabel("Camille", "Studio", false)).toBe("Embaucher Camille dans « Studio »");
    expect(hireButtonLabel("Camille", "Open Space", false)).toBe(
      "Embaucher Camille dans « Open Space »",
    );
    expect(hireButtonLabel("Rose", "Annexe", false)).toBe("Embaucher Rose dans « Annexe »");
    expect(hireButtonLabel("Camille", null, false)).toBe("Embaucher Camille");
    expect(hireButtonLabel("Camille", "Studio", true)).toBe("Embauche en cours…");
  });

  it("version courte du bouton (mobile) : prénom et bureau", () => {
    expect(hireButtonShortLabel("Camille", "Open Space", false)).toBe(
      "Embaucher Camille · Open Space",
    );
    expect(hireButtonShortLabel("Rose", "Annexe", false)).toBe("Embaucher Rose · Annexe");
    expect(hireButtonShortLabel("Rose", null, false)).toBe("Embaucher Rose");
    expect(hireButtonShortLabel("Rose", "Annexe", true)).toBe("Embauche en cours…");
  });
});

describe("permissionReminder : honnête sur ce qui demande l'accord, sans promettre ce que le profil ne fait pas", () => {
  const reminder = (id: string, name: string) =>
    permissionReminder(name, profileCapabilities(findRecruitmentProfile(id)!));
  // Profils de test : les outils prévus du catalogue évoluent, la règle d'affichage non.
  const withTools = (name: string, expectedApprovalTools: readonly string[]) =>
    permissionReminder(
      name,
      profileCapabilities({ ...findRecruitmentProfile("reviewer")!, expectedApprovalTools }),
    );

  it("modifier et commandes", () => {
    expect(reminder("frontend-developer", "Camille")).toBe(
      "Camille lèvera la main avant de modifier un fichier ou de lancer une commande : vous gardez la main sur ces actions.",
    );
  });
  it("modifier seulement", () => {
    expect(withTools("Dorothée", ["Edit", "Write"])).toBe(
      "Dorothée lèvera la main avant de modifier un fichier : vous gardez la main sur ces actions.",
    );
  });
  it("commandes seulement", () => {
    expect(withTools("Quentin", ["Bash"])).toBe(
      "Quentin lèvera la main avant de lancer une commande : vous gardez la main sur ces actions.",
    );
  });
  it("ne promet pas que « rien ne se fait » sans accord (la lecture se fait sans demander)", () => {
    for (const id of ["frontend-developer", "documentation-writer", "qa-tester"]) {
      expect(reminder(id, "Paul")).not.toMatch(/rien ne se fait/);
    }
  });
  it("lecture seule : ne promet pas de modifier", () => {
    const text = withTools("Rose", []);
    expect(text).toBe(
      "Rose a pour consigne de lire sans rien modifier : toute autre action demande d'abord votre accord.",
    );
    expect(text).not.toMatch(/lèvera la main/);
    expect(text.match(/accord/g)).toHaveLength(1);
  });
  it("n'annonce « lèvera la main » que pour ce qui demande avant", () => {
    const capabilities = [
      { kind: "read", asksFirst: false },
      { kind: "edit", asksFirst: false },
      { kind: "commands", asksFirst: true },
    ] as const;
    expect(permissionReminder("Paul", capabilities)).toBe(
      "Paul lèvera la main avant de lancer une commande : vous gardez la main sur ces actions.",
    );
  });
  it("tout est autorisé d'avance : ne promet ni main levée ni lecture seule", () => {
    const text = permissionReminder("Paul", [
      { kind: "read", asksFirst: false },
      { kind: "edit", asksFirst: false },
    ]);
    expect(text).toBe("Paul utilise ses outils autorisés sans demander votre accord.");
  });
  it("outil hors des trois familles : « une autre action »", () => {
    expect(
      permissionReminder("Paul", [
        { kind: "read", asksFirst: false },
        { kind: "other", asksFirst: true },
      ]),
    ).toBe(
      "Paul lèvera la main avant d'effectuer une autre action : vous gardez la main sur ces actions.",
    );
  });
});

describe("seatNotice : pourquoi aucun bureau n'est choisi", () => {
  const choices = seatChoices(offices, roster);

  it("rien à dire quand le choix est valide ou absent", () => {
    expect(seatNotice(choices, null, "Rose")).toBeNull();
    expect(seatNotice(choices, "b", "Rose")).toBeNull();
    expect(seatNotice(choices, "disparu", "Rose")).toBeNull();
  });

  it("le bureau choisi vient d'être complet : message, pas de bascule silencieuse", () => {
    expect(selectedOffice(choices, "a", "c")).toBeNull();
    expect(seatNotice(choices, "a", "Rose")).toBe(
      "« Alpha » vient d'être complet : choisissez un autre bureau.",
    );
  });

  it("aucun bureau n'a de poste libre : ouvrir un nouveau bureau", () => {
    expect(seatNotice([choices[0]!], null, "Rose")).toBe(
      "Aucun bureau n'a de poste libre : ouvrez un nouveau bureau pour accueillir Rose.",
    );
    expect(seatNotice([], null, "Rose")).toBe(
      "Aucun bureau n'a de poste libre : ouvrez un nouveau bureau pour accueillir Rose.",
    );
  });
});

describe("explicitChoice : le bureau présélectionné compte comme un choix (#45)", () => {
  it("le choix de l'utilisateur prime sur la présélection d'ouverture", () => {
    expect(explicitChoice("c", "b")).toBe("c");
  });
  it("sans clic, la présélection mémorisée à l'ouverture est le choix", () => {
    expect(explicitChoice(null, "b")).toBe("b");
  });
  it("rien à l'ouverture et aucun clic : pas de choix", () => {
    expect(explicitChoice(null, null)).toBeNull();
  });

  const full = seatChoices(offices, {
    ...roster,
    b: [...roster.b, agent("b", 1, "#1"), agent("b", 2, "#2"), agent("b", 3, "#3")],
  });
  it("le bureau présélectionné (non cliqué) qui se remplit : aucune bascule silencieuse", () => {
    const opening = seatChoices(offices, roster);
    const initial = preselectedOffice(opening, null);
    expect(initial).toBe("b");
    const chosen = explicitChoice(null, initial);
    expect(selectedOffice(full, chosen, null)).toBeNull();
    expect(seatNotice(full, chosen, "Rose")).toBe(
      "« Beta » vient d'être complet : choisissez un autre bureau.",
    );
  });
});

describe("hireStepEscape : Échap dans l'étape « Où va travailler X ? »", () => {
  it("revient au catalogue", () => {
    expect(hireStepEscape({ pending: false })).toBe("back");
  });
  it("est ignoré pendant l'embauche (la fenêtre reste aussi ouverte)", () => {
    expect(hireStepEscape({ pending: true })).toBe("ignore");
  });
});

describe("seatChoices : bureau du CEO (#87)", () => {
  it("n'offre jamais le bureau du CEO : on n'y embauche pas", () => {
    const ceo = officeFixture({ id: "ceo", kind: "ceo", workingDirectory: "", seats: 6 });
    expect(seatChoices([ceo, ...offices], {}).map((choice) => choice.id)).toEqual(["a", "b", "c"]);
  });
});
