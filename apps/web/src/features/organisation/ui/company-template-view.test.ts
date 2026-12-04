import { describe, expect, it } from "vitest";
import type { CompanyTemplateView } from "../application/company-template-api";
import {
  TEMPLATE_TEXT,
  countSummary,
  projectChoiceFor,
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

describe("aperçu : le projet de chaque bureau est facultatif (#138)", () => {
  it("liste les bureaux « Plus tard » mais n'empêche pas la création", () => {
    const view = previewView(template, { writing: "blog", social: "  " });
    expect(view.missing).toEqual(["social"]);
    expect(view.canCreate).toBe(true);
    expect(view.projects).toEqual({ writing: "blog" });
  });
  it("tous « Plus tard » : la création est possible, projets vides", () => {
    const view = previewView(template, {});
    expect(view.missing).toEqual(["writing", "social"]);
    expect(view.projects).toEqual({});
    expect(view.canCreate).toBe(true);
  });
  it("projets nettoyés quand ils sont choisis", () => {
    const view = previewView(template, { writing: " blog ", social: "reseaux" });
    expect(view.missing).toEqual([]);
    expect(view.projects).toEqual({ writing: "blog", social: "reseaux" });
  });
  it("refuse de créer pendant l'envoi", () => {
    expect(previewView(template, { writing: "a", social: "b" }, true).canCreate).toBe(false);
  });
});

describe("sélecteur « Projet » d'un bureau du modèle", () => {
  it("bridge relié : « Plus tard » en premier, puis les projets", () => {
    const view = projectChoiceFor({ linked: true, names: ["blog", "site"] });
    expect(view.options).toEqual([
      { value: "", label: "Plus tard" },
      { value: "blog", label: "blog" },
      { value: "site", label: "site" },
    ]);
    expect(view.disabled).toBe(false);
    expect(view.hint).toBeNull();
  });
  it("sans bridge : seulement « Plus tard », sélecteur inactif et explication courte", () => {
    const view = projectChoiceFor({ linked: false, names: ["ignoré"] });
    expect(view.options).toEqual([{ value: "", label: "Plus tard" }]);
    expect(view.disabled).toBe(true);
    expect(view.hint).toBe(TEMPLATE_TEXT.unlinkedProjectHint);
    expect(TEMPLATE_TEXT.unlinkedProjectHint).toContain("Reliez votre ordinateur");
  });
  it("relié mais liste en échec ou en chargement : un indice spécifique", () => {
    const failed = projectChoiceFor({ linked: true, names: [], listStatus: "unavailable" });
    expect(failed.hint).toBe(TEMPLATE_TEXT.projectListFailedHint);
    const loading = projectChoiceFor({ linked: true, names: [], listStatus: "loading" });
    expect(loading.hint).toBe(TEMPLATE_TEXT.projectListLoadingHint);
    const listed = projectChoiceFor({ linked: true, names: ["a"], listStatus: "listed" });
    expect(listed.hint).toBeNull();
  });
  it("relié mais aucun projet listé : « Plus tard » seul, sans blocage", () => {
    const view = projectChoiceFor({ linked: true, names: [] });
    expect(view.options).toEqual([{ value: "", label: "Plus tard" }]);
    expect(view.disabled).toBe(true);
  });
});

describe("étape de choix sans bridge", () => {
  it("n'a plus de blocage « reliez votre ordinateur d'abord »", () => {
    expect("unlinkedBanner" in TEMPLATE_TEXT).toBe(false);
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
