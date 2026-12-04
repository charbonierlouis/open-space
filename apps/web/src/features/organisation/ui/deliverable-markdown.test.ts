import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { markdownElement } from "./deliverable-markdown";

const render = (source: string) => renderToStaticMarkup(markdownElement(source));

describe("rendu Markdown assaini (contenu non fiable)", () => {
  it("rend la mise en forme courante", () => {
    const html = render("# Titre\n\nUn **gras**, une *nuance* et `du code`.\n\n- un\n- deux");
    expect(html).toContain("<h1");
    expect(html).toContain("<strong>gras</strong>");
    expect(html).toContain("<em>nuance</em>");
    expect(html).toContain("<code>du code</code>");
    expect(html).toContain("<li>un</li>");
  });

  it("rend les tableaux et les listes de tâches (GFM)", () => {
    const html = render("| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] fait");
    expect(html).toContain("<table");
    expect(html).toContain("<td>1</td>");
    expect(html).toContain('type="checkbox"');
  });

  it("nomme les cases à cocher des listes de tâches (accessibilité)", () => {
    const html = render("- [x] fait\n- [ ] à faire");
    expect(html).toContain('aria-label="Tâche terminée"');
    expect(html).toContain('aria-label="Tâche à faire"');
    expect(html).toContain("disabled");
  });

  it("n'exécute aucun <script> : le HTML brut est montré comme du texte", () => {
    const html = render("avant <script>alert(1)</script> après");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
  });

  it("ne laisse passer ni onerror ni balise <img> brute", () => {
    const html = render('<img src="x" onerror="alert(1)">');
    expect(html).not.toContain("<img");
    expect(html).not.toMatch(/<[^>]*onerror/i);
  });

  it("ne laisse passer ni iframe ni style ni formulaire bruts", () => {
    const html = render(
      '<iframe src="https://evil.test"></iframe><style>*{}</style><form action="x"></form>',
    );
    expect(html).not.toMatch(/<(iframe|style|form)/i);
  });

  it.each([
    "[clic](javascript:alert(1))",
    "[clic](JaVaScRiPt:alert(1))",
    "[clic](  javascript:alert(1))",
    "[clic](data:text/html;base64,PHNjcmlwdD4=)",
    "[clic](vbscript:x)",
    "[clic][ref]\n\n[ref]: javascript:alert(1)",
    "<javascript:alert(1)>",
  ])("neutralise le lien dangereux %s", (source) => {
    const html = render(source);
    expect(html).not.toMatch(/href="\s*(javascript|data|vbscript):/i);
  });

  it("garde les liens http(s) et mailto, ouverts sans référent ni accès à la page", () => {
    const html = render("[site](https://example.test/page) [écrire](mailto:a@example.test)");
    expect(html).toContain('href="https://example.test/page"');
    expect(html).toContain('href="mailto:a@example.test"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });

  it("ne charge aucune image (ni distante, ni data:) : le texte alternatif la remplace", () => {
    for (const source of [
      "![logo](https://tracker.test/pixel.png)",
      "![logo](data:image/png;base64,AAAA)",
      "![logo](javascript:alert(1))",
    ]) {
      const html = render(source);
      expect(html).not.toContain("<img");
      expect(html).toContain("logo");
    }
  });

  it("une source vide donne un rendu vide, sans lever", () => {
    expect(render("")).toBe("");
  });

  it("renvoie un élément React (jamais une chaîne de HTML à injecter)", () => {
    expect(isValidElement(markdownElement("# a"))).toBe(true);
  });
});
