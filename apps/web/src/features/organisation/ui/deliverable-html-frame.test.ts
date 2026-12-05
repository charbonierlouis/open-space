import { describe, expect, it } from "vitest";
import {
  HTML_FRAME_CSP,
  HTML_FRAME_VIEWPORTS,
  htmlFrame,
  type HtmlFrame,
} from "./deliverable-html-frame";

const frame = (html: string, viewport: "desktop" | "mobile" = "desktop"): HtmlFrame =>
  htmlFrame({ html, title: "Page d'accueil", viewport });

/** Directives d'une politique CSP : nom → sources. */
const directives = (csp: string): Record<string, string[]> =>
  Object.fromEntries(
    csp
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0] !== "")
      .map(([name, ...sources]) => [name, sources]),
  );

describe("cadre isolé du HTML d'un agent (contenu non fiable)", () => {
  describe("sandbox", () => {
    it("n'autorise que les scripts : le contenu s'exécute dans une origine opaque", () => {
      expect(frame("<p>x</p>").sandbox).toBe("allow-scripts");
    });

    it.each([
      "allow-same-origin",
      "allow-top-navigation",
      "allow-top-navigation-by-user-activation",
      "allow-popups",
      "allow-popups-to-escape-sandbox",
      "allow-forms",
      "allow-modals",
      "allow-downloads",
      "allow-pointer-lock",
      "allow-presentation",
      "allow-orientation-lock",
    ])("n'accorde jamais %s", (token) => {
      expect(frame("<p>x</p>").sandbox.split(/\s+/)).not.toContain(token);
    });
  });

  describe("attributs du cadre", () => {
    it("ne transmet aucun référent", () => {
      expect(frame("<p>x</p>").referrerPolicy).toBe("no-referrer");
    });

    it("porte un titre explicite pour les lecteurs d'écran", () => {
      expect(frame("<p>x</p>").title).toBe("Aperçu isolé de « Page d'accueil »");
    });

    it("n'a pas d'attribut src : le contenu n'est jamais chargé depuis une adresse", () => {
      expect(Object.keys(frame("<p>x</p>"))).not.toContain("src");
    });
  });

  describe("politique de sécurité du contenu (CSP) injectée en tête", () => {
    it("le document commence par un doctype puis par la CSP, avant le contenu de l'agent", () => {
      const { srcdoc } = frame("<h1>Bonjour</h1>");
      expect(srcdoc.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"')).toBe(
        true,
      );
      expect(srcdoc.indexOf("Content-Security-Policy")).toBeLessThan(srcdoc.indexOf("<h1>"));
      expect(srcdoc.endsWith("<h1>Bonjour</h1>")).toBe(true);
    });

    it("la CSP est celle de la constante, sans guillemet qui sortirait de l'attribut", () => {
      const { srcdoc } = frame("<p>x</p>");
      expect(srcdoc).toContain(`content="${HTML_FRAME_CSP}"`);
      expect(HTML_FRAME_CSP).not.toContain('"');
    });

    it("interdit tout par défaut : aucune requête réseau possible", () => {
      const csp = directives(HTML_FRAME_CSP);
      expect(csp["default-src"]).toEqual(["'none'"]);
      // `connect-src` (fetch, XHR, WebSocket, EventSource, beacon) retombe sur `default-src 'none'`.
      expect(csp["connect-src"]).toBeUndefined();
      for (const [name, sources] of Object.entries(csp)) {
        for (const source of sources) {
          expect(source, `${name} ${source}`).not.toMatch(/^(https?:|wss?:|\*|'self')/);
        }
      }
    });

    it("autorise seulement les scripts et styles en ligne, les images et polices en data:/blob:", () => {
      const csp = directives(HTML_FRAME_CSP);
      expect(csp["script-src"]).toEqual(["'unsafe-inline'"]);
      expect(csp["style-src"]).toEqual(["'unsafe-inline'"]);
      expect(csp["img-src"]).toEqual(["data:", "blob:"]);
      expect(csp["font-src"]).toEqual(["data:"]);
    });

    it("interdit <base>, les formulaires et les cadres imbriqués", () => {
      const csp = directives(HTML_FRAME_CSP);
      expect(csp["base-uri"]).toEqual(["'none'"]);
      expect(csp["form-action"]).toEqual(["'none'"]);
      expect(csp["frame-src"]).toBeUndefined(); // retombe sur default-src 'none'
    });

    it("le contenu de l'agent est inséré tel quel, sans pouvoir toucher à la CSP", () => {
      const hostile =
        '</head><meta http-equiv="Content-Security-Policy" content="default-src *"><script>fetch("https://evil.test")</script>';
      const { srcdoc } = frame(hostile);
      // Notre CSP est la première : une seconde ne peut qu'ajouter des restrictions.
      expect(srcdoc.indexOf(HTML_FRAME_CSP)).toBeLessThan(srcdoc.indexOf("default-src *"));
      expect(srcdoc.endsWith(hostile)).toBe(true);
    });
  });

  describe("largeur ordinateur ou mobile", () => {
    it("ordinateur : toute la largeur", () => {
      expect(frame("<p>x</p>", "desktop").width).toBe(HTML_FRAME_VIEWPORTS.desktop.width);
      expect(HTML_FRAME_VIEWPORTS.desktop.width).toBe("100%");
    });

    it("mobile : largeur d'un téléphone", () => {
      expect(frame("<p>x</p>", "mobile").width).toBe("390px");
    });

    it("la largeur ne change ni le contenu ni la sécurité", () => {
      const desktop = frame("<p>x</p>", "desktop");
      const mobile = frame("<p>x</p>", "mobile");
      expect(mobile.srcdoc).toBe(desktop.srcdoc);
      expect(mobile.sandbox).toBe(desktop.sandbox);
    });
  });

  it("un titre vide ou hostile ne casse pas le titre du cadre", () => {
    expect(htmlFrame({ html: "", title: "", viewport: "desktop" }).title).toBe(
      "Aperçu isolé d'un livrable HTML",
    );
  });
});
