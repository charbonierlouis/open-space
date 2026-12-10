import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EsbuildComponentCompiler } from "./esbuild-component-compiler";

/**
 * Essai d'intégration avec un VRAI Chromium (OPEN_SPACE_BROWSER_EXECUTABLE) : ignoré sans exécutable.
 * Le bundle du vrai compilateur est injecté comme le fait le web : `srcdoc` = doctype, CSP, puis
 * un unique `<script>`, dans un iframe `sandbox="allow-scripts"` (sans `allow-same-origin`).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

// Copie de `HTML_FRAME_CSP` (apps/web/src/features/organisation/ui/deliverable-html-frame.ts) : le
// bridge n'importe rien du web. À maintenir identique.
const HTML_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

// Origine fictive de la page hôte, servie par `page.route` : aucun réseau.
const HOST_ORIGIN = "http://open-space.test";

const SOURCE = `
import { useState } from "react";
export default function Compteur() {
  const [n, setN] = useState(0);
  return (
    <button id="b" className="bg-red-500 text-white p-4" onClick={() => setN(n + 1)}>
      Compteur : {n}
    </button>
  );
}
`;

describe.skipIf(!available)("composant compilé — Chromium réel", { timeout: 60_000 }, () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: executable, headless: true });
  });
  afterAll(async () => {
    await browser.close();
  });

  it("s'affiche dans le cadre isolé, réagit au clic et applique Tailwind", async () => {
    const result = await new EsbuildComponentCompiler().compile({
      source: SOURCE,
      language: "tsx",
      signal: new AbortController().signal,
    });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${HTML_FRAME_CSP}"><script>${result.bundle}</script>`;

    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Page hôte servie depuis une vraie origine, comme l'application : un iframe sandboxé créé
    // dans `about:blank` (`page.setContent`) fait planter Chrome 158 de la CI
    // (« Check failed: has_site_ », SIGABRT).
    await page.route(`${HOST_ORIGIN}/**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
    );
    await page.goto(`${HOST_ORIGIN}/`);
    await page.evaluate((doc) => {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.srcdoc = doc;
      document.body.appendChild(frame);
    }, srcdoc);
    const frameLocator = page.frameLocator("iframe");
    const button = frameLocator.locator("#b");
    await button.waitFor({ timeout: 15_000 });
    expect(await button.textContent()).toBe("Compteur : 0");
    await button.click();
    await expect.poll(() => button.textContent()).toBe("Compteur : 1");
    const color = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(color).not.toBe("rgba(0, 0, 0, 0)");
    expect(color).toMatch(/^(rgb|oklch|color)/);
    expect(errors).toEqual([]);
    await page.close();
  });
});
