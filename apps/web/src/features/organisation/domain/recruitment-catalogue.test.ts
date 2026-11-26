import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { hireAgent } from "./agent";
import { MAX_NAME_LENGTH } from "./entity";
import {
  RECRUITMENT_CATALOGUE,
  findRecruitmentProfile,
  profileCapabilities,
  profileTools,
  type RecruitmentProfile,
} from "./recruitment-catalogue";

const SEED_COLORS = ["#e76f51", "#2a9d8f", "#264653"];

describe("catalogue de recrutement", () => {
  it("propose les 5 profils prévus, dans l'ordre", () => {
    expect(RECRUITMENT_CATALOGUE.map((profile) => profile.draft.role)).toEqual([
      "Développeur front",
      "Développeur back",
      "Reviewer",
      "Testeur QA",
      "Rédacteur doc",
    ]);
  });

  it("donne à chaque profil un identifiant stable, unique et lisible", () => {
    const ids = RECRUITMENT_CATALOGUE.map((profile) => profile.id);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it.each(RECRUITMENT_CATALOGUE.map((profile) => [profile.id, profile] as const))(
    "le profil %s passe la validation du domaine, sans rien normaliser",
    (_id, profile) => {
      const hired = hireAgent({ id: "agent-1", now: 1 }, { ...profile.draft, officeId: null });
      expect(hired.ok).toBe(true);
      if (!hired.ok) return;
      expect(hired.value).toMatchObject(profile.draft);
      expect(profile.draft.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH - " (99)".length);
    },
  );

  it("renseigne nom, rôle, description, prompt système, outils, modèle et couleur pour chaque profil", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.draft.name.trim()).not.toBe("");
      expect(profile.draft.role.trim()).not.toBe("");
      expect(profile.description.trim().length).toBeGreaterThan(20);
      expect(profile.draft.systemPrompt.trim().length).toBeGreaterThan(20);
      expect(profileTools(profile).length).toBeGreaterThan(0);
      expect(profile.draft.appearance.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("n'utilise que le modèle par défaut (aucun identifiant de modèle inventé)", () => {
    for (const profile of RECRUITMENT_CATALOGUE) expect(profile.draft.model).toBe("");
  });

  it("donne des noms et des couleurs distincts, et différents de ceux du seed", () => {
    const colors = RECRUITMENT_CATALOGUE.map((profile) => profile.draft.appearance.color);
    expect(new Set(colors).size).toBe(5);
    for (const color of colors) expect(SEED_COLORS).not.toContain(color);
    expect(new Set(RECRUITMENT_CATALOGUE.map((profile) => profile.draft.name)).size).toBe(5);
  });

  it("ne laisse aucun outil hors lecture seule en exécution automatique", () => {
    // `allowedTools` = outils exécutés SANS demande par le bridge : y mettre Edit, Write ou Bash
    // reviendrait à auto-approuver l'écriture, quelle que soit la politique.
    for (const profile of RECRUITMENT_CATALOGUE) {
      for (const tool of profile.draft.allowedTools) expect(READ_ONLY_TOOLS).toContain(tool);
    }
  });

  it("impose ask_always dès qu'un profil prévoit un outil hors lecture seule (Edit, Write, Bash…)", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      const beyondReading = profileTools(profile).some((tool) => !READ_ONLY_TOOLS.includes(tool));
      if (beyondReading) expect(profile.draft.toolApproval).toBe("ask_always");
    }
    const front = RECRUITMENT_CATALOGUE[0]!;
    expect(front.expectedApprovalTools).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
  });

  it("ne présente aucune restriction d'outils comme un plafond dans les descriptions", () => {
    // Le bridge n'a pas de liste blanche : un outil hors `allowedTools` s'exécute si l'utilisateur
    // approuve. La description d'une carte est une consigne donnée à l'agent, pas une garantie.
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.description).not.toMatch(/jamais|impossible|ne peut pas|lecture seule/i);
    }
    for (const role of ["Reviewer", "Testeur QA", "Rédacteur doc"]) {
      const profile = RECRUITMENT_CATALOGUE.find((candidate) => candidate.draft.role === role)!;
      expect(profile.description).toContain("Consigne :");
    }
  });

  it("attribue les outils prévus à chaque profil", () => {
    const tools = (role: string) =>
      profileTools(RECRUITMENT_CATALOGUE.find((profile) => profile.draft.role === role)!);
    expect(tools("Reviewer")).toEqual([...READ_ONLY_TOOLS]);
    for (const role of ["Développeur front", "Développeur back"]) {
      expect(tools(role)).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
    }
    expect(tools("Testeur QA")).toContain("Bash");
    expect(tools("Testeur QA")).not.toContain("Write");
    expect(tools("Rédacteur doc")).toEqual(expect.arrayContaining(["Edit", "Write"]));
    expect(tools("Rédacteur doc")).not.toContain("Bash");
    // Tout le monde peut lire le code.
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profileTools(profile)).toEqual(expect.arrayContaining([...READ_ONLY_TOOLS]));
    }
  });

  it("liste chaque outil une seule fois, lecture d'abord", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      const tools = profileTools(profile);
      expect(new Set(tools).size).toBe(tools.length);
      expect(tools.slice(0, READ_ONLY_TOOLS.length)).toEqual([...READ_ONLY_TOOLS]);
    }
  });

  it("retrouve un profil par son identifiant", () => {
    const profile = RECRUITMENT_CATALOGUE[2]!;
    expect(findRecruitmentProfile(profile.id)).toBe(profile);
    expect(findRecruitmentProfile("inconnu")).toBeUndefined();
  });
});

describe("métier grand public et catégorie (#45)", () => {
  const byId = (id: string) => findRecruitmentProfile(id)!;

  it("range chaque profil dans une catégorie du catalogue", () => {
    expect(RECRUITMENT_CATALOGUE.map((profile) => profile.category)).toEqual([
      "development",
      "development",
      "quality",
      "quality",
      "writing",
    ]);
  });

  it("donne à chaque profil un métier en mots simples, sans jargon", () => {
    expect(byId("frontend-developer").jobTitle).toBe("Développeuse de sites et d'applis");
    expect(byId("backend-developer").jobTitle).toBe("Développeur des coulisses");
    expect(byId("reviewer").jobTitle).toBe("Relectrice de code");
    expect(byId("qa-tester").jobTitle).toBe("Testeur d'applis");
    expect(byId("documentation-writer").jobTitle).toBe("Rédactrice de documentation");
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.jobTitle).not.toMatch(/\b(front|back|QA|reviewer|doc)\b/i);
    }
  });

  it("accorde au féminin ou au masculin selon le profil", () => {
    expect(RECRUITMENT_CATALOGUE.map((profile) => profile.pronoun)).toEqual([
      "elle",
      "il",
      "elle",
      "il",
      "elle",
    ]);
  });

  it("ne change ni le rôle enregistré ni les règles de sécurité des profils", () => {
    expect(byId("frontend-developer").draft.role).toBe("Développeur front");
    for (const profile of RECRUITMENT_CATALOGUE) {
      for (const tool of profile.draft.allowedTools) expect(READ_ONLY_TOOLS).toContain(tool);
    }
  });
});

describe("profileCapabilities : « ce qu'il sait faire » dérivé des outils (#45)", () => {
  const read = { kind: "read", label: "Lit votre projet", asksFirst: false };
  const edit = { kind: "edit", label: "Modifie vos fichiers", asksFirst: true };
  const commands = { kind: "commands", label: "Lance des commandes", asksFirst: true };
  const byId = (id: string) => profileCapabilities(findRecruitmentProfile(id)!);

  it("lecture seule : seulement « Lit votre projet », sans demande", () => {
    expect(byId("reviewer")).toEqual([read]);
  });

  it("Edit ou Write prévus : « Modifie vos fichiers », sur demande", () => {
    expect(byId("documentation-writer")).toEqual([read, edit]);
  });

  it("Bash prévu avec modification : « Lance des commandes »", () => {
    expect(byId("frontend-developer")).toEqual([read, edit, commands]);
    expect(byId("backend-developer")).toEqual([read, edit, commands]);
  });

  it("Bash prévu sans modification : « Lance les tests »", () => {
    expect(byId("qa-tester")).toEqual([
      read,
      { kind: "commands", label: "Lance les tests", asksFirst: true },
    ]);
  });

  it("n'inscrit « Modifie vos fichiers » que pour Edit ou Write (un seul des deux suffit)", () => {
    const base = findRecruitmentProfile("reviewer")!;
    const only = (tool: string): RecruitmentProfile => ({ ...base, expectedApprovalTools: [tool] });
    expect(profileCapabilities(only("Write")).map((c) => c.kind)).toEqual(["read", "edit"]);
    expect(profileCapabilities(only("Edit")).map((c) => c.kind)).toEqual(["read", "edit"]);
    expect(profileCapabilities(only("WebFetch")).map((c) => c.kind)).toEqual(["read"]);
  });
});
