import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingPage } from "./landing-page";
import { NAV_LINKS } from "./landing-content";

const html = renderToStaticMarkup(
  createElement(LandingPage, { signUpHref: "/inscription", signInHref: "/connexion" }),
);
const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);

describe("rendu serveur de la landing page", () => {
  it("chaque ancre de la navigation et du pied de page a sa cible `id`", () => {
    const anchors = hrefs.filter((h) => h?.startsWith("#"));
    expect(anchors.length).toBeGreaterThanOrEqual(NAV_LINKS.length);
    for (const anchor of anchors) expect(ids).toContain(anchor?.slice(1));
  });

  it("un seul titre de niveau 1", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
  });

  it("« Commencer gratuitement » mène à l'adresse d'inscription reçue, « Se connecter » à celle de connexion", () => {
    expect(hrefs).toContain("/inscription");
    expect(hrefs).toContain("/connexion");
    expect(html).toMatch(/href="\/inscription"[^>]*>Commencer gratuitement</);
  });

  it("le logo mène à la racine par un lien simple", () => {
    expect(html).toMatch(/<a href="\/"[^>]*>.*?Open Space/);
  });

  it("aucune scène 3D : pas de canvas, visuel en SVG décoratif", () => {
    expect(html).not.toContain("<canvas");
    expect(html).toContain("<svg");
    expect(html).toMatch(/<svg aria-hidden="true"/);
  });
});
