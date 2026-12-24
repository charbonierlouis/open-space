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
 * Audit d'accessibilité (axe-core) du réglage « Agents au travail en même temps » (#411), dans un VRAI
 * Chromium, avec le vrai CSS et le vrai composant, en 1280 et 390 px. Ignoré sans navigateur
 * (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

interface Scenario {
  failure: { kind: "rejected"; code: string; message: string } | { kind: "unavailable" } | null;
}

/** Page de l'essai : le vrai réglage ; `onSave` joue le serveur, la valeur enregistrée suit le succès. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentLimitSettingSection } from "@/features/organisation/ui/agent-limit-setting-section";
const scenario = window.__SCENARIO__;
window.__CALLS__ = [];
function App() {
  const [value, setValue] = useState(3);
  const save = async (next) => {
    window.__CALLS__.push(next);
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (scenario.failure) return { ok: false, error: scenario.failure };
    setValue(next);
    return { ok: true, value: null };
  };
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Open Space</h1>
      <h2 className="text-xl font-bold">Réglages</h2>
      <AgentLimitSettingSection value={value} onSave={save} computerCapacity={3} />
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources de la section. */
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
    [
      path.join(UI, "agent-limit-setting-section.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("agents au travail en même temps : axe-core — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let bundle = "";
  let css = "";
  let axeSource = "";
  let scenario: Scenario;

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
    bundle = result.outputFiles[0]?.text ?? "";
    css = await stylesheet();
    axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
    http = createServer((request, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="theme-nuit"><div id="root"></div><script>window.__SCENARIO__ = ${JSON.stringify(scenario).replaceAll("<", "\\u003c")};</script><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
      );
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    browser = await chromium.launch({
      executablePath: executable,
      headless: true,
      chromiumSandbox:
        process.env.OPEN_SPACE_BROWSER_NO_SANDBOX !== "1" &&
        (typeof process.getuid === "function" ? process.getuid() !== 0 : true),
    });
    if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  });

  const open = async (width: number, height: number, failure: Scenario["failure"] = null) => {
    scenario = { failure };
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(origin);
    return page;
  };

  const violations = async (page: Page) => {
    // Le contraste est mesuré au pire moment des animations : chacune est figée à mi-parcours
    // (creux d'un `animate-pulse`), sinon le résultat dépend de l'instant de la mesure.
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        const duration = Number(animation.effect?.getTiming().duration ?? 0);
        animation.pause();
        animation.currentTime = duration / 2;
      }
    });
    await page.addScriptTag({ content: axeSource });
    return page.evaluate(async (tags) => {
      const axe = (
        window as unknown as {
          axe: {
            run: (
              c: Document,
              o: unknown,
            ) => Promise<{
              violations: {
                id: string;
                impact: string;
                nodes: { target: string[]; failureSummary: string }[];
              }[];
              passes: unknown[];
            }>;
          };
        }
      ).axe;
      const run = await axe.run(document, { runOnly: { type: "tag", values: tags } });
      return {
        passes: run.passes.length,
        violations: run.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
        })),
      };
    }, RULE_TAGS);
  };

  const shot = async (page: Page, name: string, width: number) => {
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, `limit411-${name}-${width}.png`) });
    }
  };

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  const calls = (page: Page) =>
    page.evaluate(() => (window as unknown as { __CALLS__: number[] }).__CALLS__);

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      it("valeur 3, dix choix, effet et bornes lus avec le champ, aucune violation", async () => {
        const page = await open(width, height);
        try {
          const field = page.getByRole("combobox", { name: "Agents au travail en même temps" });
          expect(await field.inputValue()).toBe("3");
          expect(await field.locator("option").count()).toBe(10);
          const help = (await field.getAttribute("aria-describedby"))!.split(" ")[0];
          expect(await page.getByText("Cet ordinateur limite").count()).toBe(0);
          expect(await page.locator(`[id="${help}"]`).textContent()).toMatch(
            /quota Claude.*De 1 à 10/,
          );
          await shot(page, "initial", width);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("au clavier : la valeur est enregistrée, annoncée, et le focus reste sur le champ", async () => {
        const page = await open(width, height);
        try {
          const field = page.getByRole("combobox");
          await field.focus();
          await page.keyboard.press("8");
          await page
            .getByRole("status")
            .filter({ hasText: "Enregistré : 8 agents au travail en même temps." })
            .waitFor();
          expect(await calls(page)).toEqual([8]);
          expect(await field.inputValue()).toBe("8");
          expect(await field.evaluate((element) => element === document.activeElement)).toBe(true);
          await page.getByText("Cet ordinateur limite à 3 agents en même temps").waitFor();
          const described = (await field.getAttribute("aria-describedby"))!.split(" ");
          expect(await page.locator(`[id="${described[1]}"]`).textContent()).toContain(
            "Cet ordinateur limite à 3",
          );
          await shot(page, "enregistre", width);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("échec : message en role=alert et retour à l'ancienne valeur", async () => {
        const page = await open(width, height, { kind: "unavailable" });
        try {
          const field = page.getByRole("combobox");
          await field.selectOption("6");
          await page.getByRole("alert").filter({ hasText: "Le réglage reste à 3." }).waitFor();
          expect(await field.inputValue()).toBe("3");
          await shot(page, "echec", width);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
