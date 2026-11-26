import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { err, ok } from "../domain/result";
import {
  APPROVAL_LEGEND,
  agencyAvailability,
  attemptHire,
  hireErrorPlacement,
  isRecruitDisabled,
  panelHireError,
  defaultOfficeChoice,
  describeHireFailure,
  hireSuccessMessage,
  JOINED_TOAST_MS,
  joinedTeamMessage,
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

  it("distingue les outils exécutés sans demande de ceux dont l'usage est prévu sur approbation", () => {
    const front = profileCard(RECRUITMENT_CATALOGUE[0]!);
    expect(front.tools.find((tool) => tool.name === "Read")).toEqual({
      name: "Read",
      onApproval: false,
    });
    for (const name of ["Edit", "Write", "Bash"]) {
      expect(front.tools.find((tool) => tool.name === name)).toEqual({ name, onApproval: true });
    }
    const reviewer = profileCard(RECRUITMENT_CATALOGUE[2]!);
    expect(reviewer.tools.every((tool) => !tool.onApproval)).toBe(true);
  });

  it("affiche un identifiant de modèle tel quel", () => {
    const profile = RECRUITMENT_CATALOGUE[0]!;
    const card = profileCard({ ...profile, draft: { ...profile.draft, model: "claude-x" } });
    expect(card.model).toBe("claude-x");
  });
});

describe("légende et note Bash", () => {
  it("ne présente pas les pointillés comme un plafond : tout autre outil demande aussi l'approbation", () => {
    expect(APPROVAL_LEGEND).toContain("sans demande");
    expect(APPROVAL_LEGEND).toContain("Tout autre outil");
    expect(APPROVAL_LEGEND).toContain("pointillés");
    expect(APPROVAL_LEGEND).toContain("avec votre approbation, à chaque usage");
  });

  it("signale sur les cartes qui prévoient Bash qu'une commande approuvée a les droits de l'utilisateur", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      const card = profileCard(profile);
      const plansBash = profile.expectedApprovalTools.includes("Bash");
      if (plansBash) {
        expect(card.bashNote).toContain("Bash");
        expect(card.bashNote).toContain("vos droits");
        expect(card.bashNote).toContain("#33");
      } else {
        expect(card.bashNote).toBeNull();
      }
    }
    expect(RECRUITMENT_CATALOGUE.some((p) => p.expectedApprovalTools.includes("Bash"))).toBe(true);
  });
});

describe("attemptHire", () => {
  it("renvoie le résultat de la session tel quel", async () => {
    const failure = err({ kind: "unavailable" } as const);
    expect(await attemptHire(() => Promise.resolve(failure))).toBe(failure);
  });

  it("transforme une promesse rejetée en échec « indisponible » (le formulaire ne reste pas bloqué)", async () => {
    expect(await attemptHire(() => Promise.reject(new Error("boum")))).toEqual(
      err({ kind: "unavailable" }),
    );
    expect(await attemptHire(() => Promise.resolve(ok(agentFixture())))).toMatchObject({
      ok: true,
    });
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

describe("isRecruitDisabled : un seul recrutement à la fois dans l'Agence", () => {
  it("rien en cours : tous les « Recruter » sont actifs", () => {
    expect(isRecruitDisabled(null, "reviewer")).toBe(false);
  });

  it("recrutement en cours : les autres profils sont désactivés, pas celui en cours", () => {
    expect(isRecruitDisabled("reviewer", "qa-tester")).toBe(true);
    expect(isRecruitDisabled("reviewer", "reviewer")).toBe(false);
  });
});

describe("hireErrorPlacement : où annoncer l'échec d'un recrutement", () => {
  const error = { profileId: "reviewer", message: "Non." };

  it("aucune erreur : nulle part", () => {
    expect(hireErrorPlacement(null, { shown: true, choosing: "reviewer" })).toBe("none");
  });

  it("dans le formulaire du profil soumis quand il est ouvert", () => {
    expect(hireErrorPlacement(error, { shown: true, choosing: "reviewer" })).toBe("form");
  });

  it("jamais dans la carte d'un autre profil : zone du panneau", () => {
    expect(hireErrorPlacement(error, { shown: true, choosing: "qa-tester" })).toBe("panel");
    expect(hireErrorPlacement(error, { shown: true, choosing: null })).toBe("panel");
  });

  it("Agence fermée : zone du panneau, toujours présente (jamais perdue)", () => {
    expect(hireErrorPlacement(error, { shown: false, choosing: "reviewer" })).toBe("panel");
  });
});

describe("panelHireError", () => {
  it("nomme le profil concerné devant le message", () => {
    expect(panelHireError("Reviewer", "Non.")).toBe("Recrutement de Reviewer : Non.");
  });
});

describe("bulle « a rejoint l'équipe » (#45)", () => {
  it("annonce le nom final donné par le serveur", () => {
    expect(joinedTeamMessage("Rose (2)")).toBe("Rose (2) a rejoint l'équipe");
  });

  it("disparaît seule après quelques secondes", () => {
    expect(JOINED_TOAST_MS).toBeGreaterThanOrEqual(3000);
    expect(JOINED_TOAST_MS).toBeLessThanOrEqual(10000);
  });
});
