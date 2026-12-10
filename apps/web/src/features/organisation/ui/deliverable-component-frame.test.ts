import { describe, expect, it } from "vitest";
import { componentFrame } from "./deliverable-component-frame";
import { HTML_FRAME_CSP } from "./deliverable-html-frame";

const BUNDLE = "(()=>{document.body.textContent='ok'})();";

const frame = (bundle = BUNDLE) => {
  const result = componentFrame({ bundle, title: "Compteur" });
  if (result === null) throw new Error("cadre refusé");
  return result;
};

describe("cadre isolé d'un composant React compilé (#153, contenu non fiable)", () => {
  it("document : doctype, puis CSP, puis un seul <script> qui contient le bundle", () => {
    expect(frame().srcdoc).toBe(
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="${HTML_FRAME_CSP}"><script>${BUNDLE}</script>`,
    );
  });

  it("sandbox : uniquement allow-scripts, jamais allow-same-origin, pas de référent", () => {
    const { sandbox, referrerPolicy } = frame();
    expect(sandbox).toBe("allow-scripts");
    expect(sandbox).not.toContain("allow-same-origin");
    expect(referrerPolicy).toBe("no-referrer");
  });

  it("la CSP du srcdoc coupe le réseau : default-src 'none', aucune source distante", () => {
    const { srcdoc } = frame();
    const csp = /content="([^"]+)"/.exec(srcdoc)?.[1] ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/connect-src|https?:|wss?:|\*/);
    expect(srcdoc).not.toContain("allow-same-origin");
  });

  it.each(["</script>", "</SCRIPT>", "</script ", "<!--"])(
    "un bundle qui contient %s n'est jamais injecté",
    (danger) => {
      expect(componentFrame({ bundle: `a ${danger} b`, title: "x" })).toBeNull();
    },
  );

  it("titre accessible, sans caractère de contrôle", () => {
    expect(frame().title).toBe("Aperçu isolé de « Compteur »");
    expect(componentFrame({ bundle: BUNDLE, title: "a\nb" })?.title).toBe(
      "Aperçu isolé de « a b »",
    );
  });
});
