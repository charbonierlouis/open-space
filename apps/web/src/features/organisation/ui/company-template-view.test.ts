import { describe, expect, it } from "vitest";
import type { CompanyTemplateView } from "../application/company-template-api";
import {
  TEMPLATE_TEXT,
  countSummary,
  pickView,
  previewView,
  shouldOfferTemplate,
  templateSteps,
  templateSummary,
} from "./company-template-view";

const agent = (n: number) => ({ profileId: `p${n}`, name: `A${n}`, role: "R", color: "#fff" });
const template: CompanyTemplateView = {
  id: "content",
  name: "Créateur de contenu",
  description: "Écrire.",
  icon: "✍️",
  offices: [
    { key: "writing", name: "Rédaction", ambiance: "garden", agents: [agent(1), agent(2)] },
    { key: "social", name: "Réseaux", ambiance: "carpet", agents: [agent(3), agent(4)] },
  ],
};

describe("résumé d'un modèle", () => {
  it("« n bureaux · m agents »", () => {
    expect(templateSummary(template)).toBe("2 bureaux · 4 agents");
  });
  it("accorde au singulier", () => {
    expect(countSummary(1, 1)).toBe("1 bureau · 1 agent");
    expect(countSummary(0, 0)).toBe("0 bureau · 0 agent");
  });
});

describe("aperçu : un projet par bureau", () => {
  it("liste les bureaux sans projet et bloque la création", () => {
    const view = previewView(template, { writing: "blog", social: "  " });
    expect(view.missing).toEqual(["social"]);
    expect(view.canCreate).toBe(false);
  });
  it("autorise la création quand chaque bureau a un projet, projets nettoyés", () => {
    const view = previewView(template, { writing: " blog ", social: "reseaux" });
    expect(view.canCreate).toBe(true);
    expect(view.projects).toEqual({ writing: "blog", social: "reseaux" });
  });
  it("refuse de créer pendant l'envoi", () => {
    expect(previewView(template, { writing: "a", social: "b" }, true).canCreate).toBe(false);
  });
});

describe("étape de choix", () => {
  it("bridge relié : les modèles sont choisissables, pas de bandeau", () => {
    expect(pickView({ linked: true })).toEqual({ canPickTemplate: true, banner: null });
  });
  it("bridge non relié : seul « Entreprise vide », avec le bandeau", () => {
    expect(pickView({ linked: false })).toEqual({
      canPickTemplate: false,
      banner: "Reliez votre ordinateur pour choisir un modèle",
    });
    expect(TEMPLATE_TEXT.emptyCompany).toBe("Entreprise vide");
  });
});

describe("quand proposer l'écran", () => {
  const base = {
    companyReady: true,
    welcomePending: false,
    officesLoaded: true,
    hasStandardOffice: false,
    dismissed: false,
  };
  it("après l'accueil, sans bureau standard", () => {
    expect(shouldOfferTemplate(base)).toBe(true);
  });
  it.each([
    { welcomePending: true },
    { hasStandardOffice: true },
    { dismissed: true },
    { officesLoaded: false },
    { companyReady: false },
  ])("pas proposé si %o", (change) => {
    expect(shouldOfferTemplate({ ...base, ...change })).toBe(false);
  });
});

describe("templateSteps : « 1 · Modèle », « 2 · Aperçu », « 3 · Outils »", () => {
  it("trois étapes numérotées, la courante marquée", () => {
    expect(templateSteps("pick")).toEqual([
      { number: 1, label: "Modèle", state: "current" },
      { number: 2, label: "Aperçu", state: "todo" },
      { number: 3, label: "Outils", state: "todo" },
    ]);
  });

  it("les étapes passées sont faites, les suivantes à venir", () => {
    expect(templateSteps("tools").map((step) => step.state)).toEqual(["done", "done", "current"]);
    expect(templateSteps("preview").map((step) => step.state)).toEqual(["done", "current", "todo"]);
  });

  it("libellé lu à voix haute : « Étape 3 sur 3 : Outils »", () => {
    expect(TEMPLATE_TEXT.toolsContinue).toBe("Choisir les outils");
    expect(TEMPLATE_TEXT.toolsBack).toBe("Retour à l'aperçu");
    expect(TEMPLATE_TEXT.toolsIntro).toContain("plus tard");
  });
});
