import { describe, expect, it } from "vitest";
import { escapeHtml, highlightCode, languageOf, MAX_HIGHLIGHT_LENGTH } from "./deliverable-code";

describe("languageOf", () => {
  it("déduit le langage de l'extension", () => {
    expect(languageOf("src/app.ts")).toBe("typescript");
    expect(languageOf("run.PY")).toBe("python");
    expect(languageOf("style.css")).toBe("css");
    expect(languageOf("data.json")).toBe("json");
    expect(languageOf("conf.yml")).toBe("yaml");
  });

  it("inconnu ou absent : pas de coloration", () => {
    expect(languageOf("notes.txt")).toBeNull();
    expect(languageOf("Makefile")).toBeNull();
    expect(languageOf("a.constructor")).toBeNull();
  });
});

describe("escapeHtml", () => {
  it("échappe les cinq caractères dangereux", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });
});

describe("highlightCode", () => {
  it("colore le code avec des balises de classe", async () => {
    const html = await highlightCode("const a = 1;", "typescript");
    expect(html).toContain('<span class="hljs-keyword">const</span>');
  });

  it("échappe le contenu : un script dans le code reste du texte", async () => {
    const html = await highlightCode('const s = "<script>alert(1)</script>";', "javascript");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
  });

  it("sans langage ou langage inconnu : texte échappé, non coloré", async () => {
    expect(await highlightCode("<b>x</b>", null)).toBe("&lt;b&gt;x&lt;/b&gt;");
    expect(await highlightCode("<b>x</b>", "klingon")).toBe("&lt;b&gt;x&lt;/b&gt;");
  });

  it("un très gros fichier n'est pas coloré (réactivité) mais reste échappé", async () => {
    const big = "<".repeat(MAX_HIGHLIGHT_LENGTH + 1);
    const html = await highlightCode(big, "typescript");
    expect(html).toBe("&lt;".repeat(MAX_HIGHLIGHT_LENGTH + 1));
  });
});
