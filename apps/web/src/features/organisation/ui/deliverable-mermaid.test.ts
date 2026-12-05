import { describe, expect, it } from "vitest";
import {
  MAX_MERMAID_SOURCE_LENGTH,
  MERMAID_CONFIG,
  renderMermaid,
  type MermaidApi,
} from "./deliverable-mermaid";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>';

class FakeMermaid implements MermaidApi {
  initialized: unknown[] = [];
  rendered: string[] = [];
  fail = false;
  svg = SVG;
  initialize(config: unknown) {
    this.initialized.push(config);
  }
  render(_id: string, source: string) {
    this.rendered.push(source);
    if (this.fail) return Promise.reject(new Error("Parse error on line 2"));
    return Promise.resolve({ svg: this.svg });
  }
}

describe("configuration de Mermaid", () => {
  it("niveau de sécurité strict : pas de clic, pas de HTML dans les étiquettes", () => {
    expect(MERMAID_CONFIG.securityLevel).toBe("strict");
    expect(MERMAID_CONFIG.startOnLoad).toBe(false);
    expect(MERMAID_CONFIG.flowchart.htmlLabels).toBe(false);
  });
});

describe("renderMermaid", () => {
  it("charge la bibliothèque à la demande, l'initialise en mode strict et rend un schéma", async () => {
    const mermaid = new FakeMermaid();
    let loads = 0;
    const result = await renderMermaid("graph TD; A-->B", () => {
      loads += 1;
      return Promise.resolve(mermaid);
    });
    expect(loads).toBe(1);
    expect(mermaid.initialized).toEqual([MERMAID_CONFIG]);
    expect(mermaid.rendered).toEqual(["graph TD; A-->B"]);
    expect(result).toEqual({ ok: true, value: `data:image/svg+xml;base64,${btoa(SVG)}` });
  });

  it("le schéma n'est donné que sous forme de data URL pour <img> (jamais du balisage à insérer)", async () => {
    const mermaid = new FakeMermaid();
    mermaid.svg = "<svg><script>alert(1)</script></svg>";
    const result = await renderMermaid("graph TD; A-->B", () => Promise.resolve(mermaid));
    expect(result.ok && result.value).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/);
  });

  it("source invalide : un message clair, sans détail technique", async () => {
    const mermaid = new FakeMermaid();
    mermaid.fail = true;
    const result = await renderMermaid("pas un schéma", () => Promise.resolve(mermaid));
    expect(result).toEqual({
      ok: false,
      error: "Ce schéma Mermaid n'a pas pu être dessiné : sa syntaxe est invalide.",
    });
  });

  it("bibliothèque impossible à charger : message clair", async () => {
    const result = await renderMermaid("graph TD; A-->B", () => Promise.reject(new Error("x")));
    expect(result.ok).toBe(false);
  });

  it("une source démesurée n'est même pas confiée à Mermaid", async () => {
    const mermaid = new FakeMermaid();
    const result = await renderMermaid("a".repeat(MAX_MERMAID_SOURCE_LENGTH + 1), () =>
      Promise.resolve(mermaid),
    );
    expect(result.ok).toBe(false);
    expect(mermaid.rendered).toEqual([]);
  });
});
