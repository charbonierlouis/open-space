import { describe, expect, it } from "vitest";
import {
  FAQ,
  FEATURES,
  FINAL_CTA,
  FOOTER_LINKS,
  HERO,
  LANDING_METADATA,
  NAV_LINKS,
  SECTION_IDS,
  SIGN_IN_HREF,
  SIGN_UP_HREF,
  STEPS,
  TRUST_POINTS,
} from "./landing-content";
import { SIGN_IN_PATH, SIGN_UP_PATH } from "../../../app/auth/access-decision";

/** Tous les textes affichés, à plat : pour vérifier le vocabulaire grand public. */
const allTexts = (): string[] => [
  LANDING_METADATA.title,
  LANDING_METADATA.description,
  HERO.title,
  HERO.subtitle,
  HERO.badge,
  HERO.primaryCta,
  HERO.secondaryCta,
  ...NAV_LINKS.map((l) => l.label),
  ...STEPS.flatMap((s) => [s.title, s.text]),
  ...FEATURES.flatMap((f) => [f.title, f.text]),
  ...TRUST_POINTS.flatMap((t) => [t.title, t.text]),
  ...FAQ.flatMap((q) => [q.question, q.answer]),
  FINAL_CTA.title,
  FINAL_CTA.text,
  FINAL_CTA.cta,
  ...FOOTER_LINKS.map((l) => l.label),
];

describe("contenu de la landing page", () => {
  it("« Commencer » mène à l'inscription, « Se connecter » à la connexion", () => {
    expect(SIGN_UP_HREF).toBe(SIGN_UP_PATH);
    expect(SIGN_IN_HREF).toBe(SIGN_IN_PATH);
  });

  it("chaque lien de la navigation vise une section existante", () => {
    const ids = Object.values(SECTION_IDS);
    const anchors = NAV_LINKS.filter((l) => l.href.startsWith("#"));
    expect(anchors.length).toBeGreaterThanOrEqual(3);
    for (const link of anchors) expect(ids).toContain(link.href.slice(1));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("« Voir comment ça marche » vise la section des étapes", () => {
    expect(HERO.secondaryHref).toBe(`#${SECTION_IDS.steps}`);
  });

  it("trois étapes numérotées dans l'ordre ; la première est l'installation de l'application", () => {
    expect(STEPS).toHaveLength(3);
    expect(STEPS[0]?.title).toBe("Installez l'application");
  });

  it("six fonctionnalités : boutique, workflows, autorisations, suivi en direct, tâches, étage", () => {
    expect(FEATURES).toHaveLength(6);
    expect(new Set(FEATURES.map((f) => f.title)).size).toBe(6);
  });

  it("trois engagements de confiance et au moins quatre questions distinctes", () => {
    expect(TRUST_POINTS).toHaveLength(3);
    expect(FAQ.length).toBeGreaterThanOrEqual(4);
    expect(new Set(FAQ.map((q) => q.question)).size).toBe(FAQ.length);
  });

  it("vocabulaire grand public : aucun terme technique", () => {
    const technical =
      /websocket|bridge|token|jeton|\bapi\b|\bcli\b|terminal|\bport\b|localhost|127\.0\.0\.1|\bsdk\b|\bmcp\b|npm|github|json|serveur|code d'appairage|claude code/i;
    for (const text of allTexts()) expect(text).not.toMatch(technical);
  });

  it("aucun nom de marque tiers, sauf la mention sobre « Claude »", () => {
    const brands =
      /openai|chatgpt|gpt|gemini|google|microsoft|slack|notion|jira|trello|zapier|apple|amazon|meta\b|copilot|cursor/i;
    for (const text of allTexts()) expect(text).not.toMatch(brands);
    expect(HERO.badge).toBe("Fonctionne avec Claude");
  });

  it("métadonnées : titre et description de longueur raisonnable pour les moteurs de recherche", () => {
    expect(LANDING_METADATA.title).toContain("Open Space");
    expect(LANDING_METADATA.description.length).toBeGreaterThan(50);
    expect(LANDING_METADATA.description.length).toBeLessThanOrEqual(160);
  });
});
