import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { hireAgent } from "./agent";
import { MAX_NAME_LENGTH } from "./entity";
import {
  RECRUITMENT_CATALOGUE,
  WRITING_TOOLS,
  findRecruitmentProfile,
  profileTools,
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

  it("ne laisse aucun outil d'écriture ou de commande en exécution automatique", () => {
    // `allowedTools` = outils exécutés SANS demande par le bridge : y mettre Edit, Write ou Bash
    // reviendrait à auto-approuver l'écriture, quelle que soit la politique.
    for (const profile of RECRUITMENT_CATALOGUE) {
      for (const tool of profile.draft.allowedTools) expect(WRITING_TOOLS).not.toContain(tool);
    }
  });

  it("impose ask_always dès qu'un profil dispose d'Edit, Write ou Bash", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      const writes = profileTools(profile).some((tool) => WRITING_TOOLS.includes(tool));
      if (writes) expect(profile.draft.toolApproval).toBe("ask_always");
    }
    expect(WRITING_TOOLS).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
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
