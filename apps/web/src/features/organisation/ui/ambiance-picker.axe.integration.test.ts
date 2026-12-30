import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { compile } from "tailwindcss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Sélecteur d'ambiance à 10 thèmes (#440), dans un VRAI Chromium, avec le vrai CSS et le vrai
 * composant : grille, clavier, cibles tactiles et audit axe-core. Ignoré sans navigateur
 * (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

/** Page de l'essai : le vrai sélecteur (4 thèmes) et la même grille avec 10 entrées factices. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AmbianceGrid, AmbiancePicker } from "@/features/organisation/ui/ambiance-picker";
const fake = [
  "Parquet clair", "Salle gaming", "Jardin", "Moquette", "Loft industriel",
  "Salle serveurs", "Studio créatif", "Atelier post-it", "Laboratoire", "Bibliothèque",
].map((label, index) => ({
  id: "theme-" + index,
  label,
  wall: "#bed2df",
  floor: "#d9b47d",
  ...(index === 6 ? { hint: "Marketing, social média" } : {}),
}));
function App() {
  const [real, setReal] = useState("light_wood");
  const [value, setValue] = useState("theme-0");
  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold">Open Space</h1>
      <fieldset className="min-w-0 border-0 p-0">
        <legend>Ambiance</legend>
        <AmbiancePicker name="real" value={real} onChange={setReal} />
      </fieldset>
      <fieldset id="ten" className="min-w-0 border-0 p-0">
        <legend>Dix ambiances</legend>
        <AmbianceGrid options={fake} name="fake" value={value} onChange={setValue} />
      </fieldset>
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources du sélecteur. */
async function stylesheet(): Promise<string> {
  const root = path.dirname(require.resolve("tailwindcss/package.json"));
  const compiler = await compile(await readFile(path.join(SRC, "app/globals.css"), "utf8"), {
    base: root,
    loadStylesheet: async (id, base) => {
      const file = id === "tailwindcss" ? path.join(root, "index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  const sources = await Promise.all(
    [path.join(UI, "ambiance-picker.tsx"), path.join(SRC, "shared/ui/surface.ts")].map((file) =>
      readFile(file, "utf8"),
    ),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("sélecteur d'ambiance — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let axeSource = "";

  beforeAll(async () => {
    const result = await build({
      stdin: { contents: HARNESS, resolveDir: WEB_ROOT, loader: "tsx" },
      bundle: true,
      format: "iife",
      platform: "browser",
      write: false,
      jsx: "automatic",
      minify: true,
      alias: { "@": SRC },
      define: { "process.env.NODE_ENV": '"production"' },
    });
    const bundle = result.outputFiles[0]?.text ?? "";
    const css = await stylesheet();
    axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
    http = createServer((_request, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="theme-nuit"><div id="root"></div><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
      );
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    browser = await chromium.launch({ executablePath: executable });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => http?.close(() => resolve()));
  });

  async function open(width: number): Promise<Page> {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(origin);
    await page.waitForSelector("#ten input");
    return page;
  }

  /** Nombre de colonnes (abscisses distinctes) et plus petite dimension des cartes à 10 entrées. */
  const measure = (page: Page) =>
    page.evaluate(() => {
      const boxes = [...document.querySelectorAll("#ten label")].map((label) =>
        label.getBoundingClientRect(),
      );
      return {
        count: boxes.length,
        columns: new Set(boxes.map((box) => Math.round(box.x))).size,
        smallest: Math.min(...boxes.map((box) => Math.min(box.width, box.height))),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });

  it.each([
    [320, 2],
    [360, 2],
    [1280, 5],
  ])("à %i px : %i colonnes, sans défilement horizontal", async (width, columns) => {
    const page = await open(width);
    const layout = await measure(page);
    if (screenshotDir !== undefined && screenshotDir !== "") {
      await mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `ambiance-picker-${width}.png`),
        fullPage: true,
      });
    }
    expect(layout).toMatchObject({ count: 10, columns, overflow: 0 });
    expect(layout.smallest).toBeGreaterThanOrEqual(44);
    await page.close();
  });

  it("chaque choix montre son nom et une vignette mur, sol et mobilier", async () => {
    const page = await open(360);
    await expect(page.getByRole("radio", { name: /Loft industriel/ }).count()).resolves.toBe(1);
    const drawings = await page.evaluate(() =>
      [...document.querySelectorAll("#ten label svg")].map((svg) => ({
        hidden: svg.getAttribute("aria-hidden"),
        parts: [...svg.querySelectorAll("[data-part]")].map((part) =>
          part.getAttribute("data-part"),
        ),
      })),
    );
    expect(drawings).toHaveLength(10);
    for (const drawing of drawings) {
      expect(drawing).toEqual({ hidden: "true", parts: ["wall", "floor", "furniture"] });
    }
    await page.close();
  });

  it("les flèches changent le choix et le groupe n'a qu'un arrêt de tabulation", async () => {
    const page = await open(360);
    const radio = (name: RegExp) => page.locator("#ten").getByRole("radio", { name });
    await radio(/Parquet clair/).focus();
    await page.keyboard.press("ArrowRight");
    await expect(radio(/Salle gaming/).isChecked()).resolves.toBe(true);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(
      radio(/Salle gaming/).evaluate((input) => input === document.activeElement),
    ).resolves.toBe(true);
    await page.close();
  });

  it.each([360, 1280])("axe-core : aucune violation à %i px", async (width) => {
    const page = await open(width);
    await page.addScriptTag({ content: axeSource });
    const violations = await page.evaluate(async (tags) => {
      const axe = (
        window as unknown as {
          axe: {
            run: (context: Document, options: unknown) => Promise<{ violations: { id: string }[] }>;
          };
        }
      ).axe;
      const report = await axe.run(document, { runOnly: { type: "tag", values: tags } });
      return report.violations.map((violation) => violation.id);
    }, RULE_TAGS);
    expect(violations).toEqual([]);
    await page.close();
  });
});
