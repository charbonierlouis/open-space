import { describe, expect, it } from "vitest";
import { findRecruitmentProfile } from "./recruitment-catalogue";
import {
  COMPANY_TEMPLATES,
  MAX_TEMPLATE_AGENTS_PER_OFFICE,
  checkCompanyTemplate,
  findCompanyTemplate,
  templateSeats,
  type CompanyTemplate,
} from "./company-template";

const exists = (id: string) => findRecruitmentProfile(id) !== undefined;

const valid: CompanyTemplate = {
  id: "test",
  name: "Test",
  description: "Un modèle de test.",
  icon: "🧪",
  defaultWorkflowId: null,
  offices: [{ key: "a", name: "Bureau A", ambiance: "garden", profileIds: ["frontend-developer"] }],
};

describe("modèle d'entreprise (domaine)", () => {
  it("accepte un modèle valide", () => {
    expect(checkCompanyTemplate(valid, exists)).toEqual({ ok: true, value: valid });
  });

  it("refuse un rôle absent du catalogue", () => {
    const template = { ...valid, offices: [{ ...valid.offices[0]!, profileIds: ["inconnu"] }] };
    expect(checkCompanyTemplate(template, exists)).toMatchObject({ ok: false });
  });

  it("refuse un modèle sans bureau, sauf l'entreprise vide", () => {
    expect(checkCompanyTemplate({ ...valid, offices: [] }, exists)).toMatchObject({ ok: false });
    expect(checkCompanyTemplate({ ...valid, id: "empty", offices: [] }, exists)).toMatchObject({
      ok: true,
    });
  });

  it("refuse un bureau trop peuplé, une clé de bureau en double et un bureau vide", () => {
    const crowded = Array.from({ length: MAX_TEMPLATE_AGENTS_PER_OFFICE + 1 }, () => "qa-tester");
    for (const offices of [
      [{ ...valid.offices[0]!, profileIds: crowded }],
      [valid.offices[0]!, valid.offices[0]!],
      [{ ...valid.offices[0]!, profileIds: [] }],
    ]) {
      expect(checkCompanyTemplate({ ...valid, offices }, exists)).toMatchObject({ ok: false });
    }
  });

  it("donne au bureau assez de places pour ses agents (entre 4 et 6)", () => {
    expect(templateSeats(1)).toBe(4);
    expect(templateSeats(5)).toBe(5);
    expect(templateSeats(6)).toBe(6);
  });
});

describe("catalogue des modèles d'entreprise (#84)", () => {
  it("propose les 7 modèles, entreprise vide comprise", () => {
    expect(COMPANY_TEMPLATES.map((template) => template.id)).toEqual([
      "frontend",
      "backend",
      "fullstack",
      "saas",
      "content",
      "data",
      "empty",
    ]);
  });

  it.each(COMPANY_TEMPLATES.map((template) => [template.id, template] as const))(
    "le modèle %s est valide : chaque rôle existe dans la boutique",
    (_id, template) => {
      expect(checkCompanyTemplate(template, exists)).toMatchObject({ ok: true });
      expect(template.defaultWorkflowId).toBeNull();
    },
  );

  it("« Développeur full stack » compte 2 bureaux et 4 agents", () => {
    const template = findCompanyTemplate("fullstack")!;
    expect(template.offices).toHaveLength(2);
    expect(template.offices.flatMap((office) => office.profileIds)).toHaveLength(4);
  });

  it("« Entreprise vide » n'a aucun bureau", () => {
    expect(findCompanyTemplate("empty")!.offices).toEqual([]);
    expect(findCompanyTemplate("inconnu")).toBeUndefined();
  });
});
