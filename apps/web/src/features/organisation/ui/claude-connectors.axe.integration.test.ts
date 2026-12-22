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
 * Audit d'accessibilité (axe-core) de la section « Connecteurs » de Claude Code (#290) et de la recherche
 * dans le registre officiel MCP (#195, qui ne fait que préremplir « Ajouter un connecteur »), dans un VRAI
 * Chromium, avec le vrai CSS Tailwind et les vrais composants, en 1280 et 390 px : liste (personnel,
 * claude.ai, géré par l'organisation, en échec), ordinateur non relié, formulaire d'ajout, résultats du
 * registre. Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

interface Scenario {
  available: boolean;
  connectors: unknown[];
  /** Réponse du faux registre. */
  search: Record<string, unknown>;
}

const HARNESS = `
import { createRoot } from "react-dom/client";
import { ClaudeConnectorsSection } from "@/features/organisation/ui/claude-connectors-section";
import { FakeConnectorSearchApi } from "@/features/organisation/infrastructure/fake-connector-search-api";
const scenario = window.__SCENARIO__;
const search = new FakeConnectorSearchApi(scenario.search);
window.__ADDED__ = [];
const listeners = new Set();
const bridge = {
  list() {
    setTimeout(() => { for (const l of [...listeners]) l({ type: "listed", list: { state: "ok", connectors: scenario.connectors, truncated: false } }); }, 10);
    return true;
  },
  add: async (draft) => { window.__ADDED__.push(draft); return { ok: true, name: draft.name }; },
  remove: async (name) => ({ ok: true, name }),
  trust: async (name, trusted) => ({ ok: true, name, trusted }),
  login: () => true,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
};
function App() {
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Réglages</h1>
      <h2 className="text-xl font-bold">Outils de l'entreprise</h2>
      <ClaudeConnectorsSection access={{ available: scenario.available, trustSupported: true, bridge }} search={search} />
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
      path.join(UI, "claude-connectors-section.tsx"),
      path.join(UI, "claude-connector-form-panel.tsx"),
      path.join(UI, "claude-connectors-view.ts"),
      path.join(UI, "connector-search-panel.tsx"),
      path.join(UI, "tool-form-parts.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),

      path.join(SRC, "shared/ui/button.ts"),
      path.join(SRC, "shared/ui/surface.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)(
  "chercher un connecteur dans le registre (#195) : axe-core — Chromium réel",
  () => {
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

    const open = async (next: Scenario, width: number, height: number) => {
      scenario = next;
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
        await page.screenshot({
          path: path.join(screenshotDir, `connecteurs195-${name}-${width}.png`),
        });
      }
    };

    const CONNECTABLE = {
      kind: "connectable",
      name: "Notion",
      description: "Pages et bases Notion <b>gras</b>.",
      url: "https://mcp.notion.example/mcp",
      transport: "http",
    };
    const KEY = {
      kind: "key_required",
      name: "Api Cle",
      description: "Demande une clé.",
      url: "https://cle.example/mcp",
      transport: "sse",
      headerName: "X-Api-Key",
    };
    const LOCAL = {
      kind: "local_install",
      name: "Paquet local",
      description: "S'installe sur l'ordinateur.",
      packages: [{ registryType: "npm", identifier: "@x/y" }],
    };
    const CONNECTORS = [
      {
        name: "slack",
        scope: "user",
        removable: true,
        transport: "http",
        url: "https://mcp.slack.com/mcp",
        status: "connected",
      },
      {
        name: "fichiers",
        scope: "user",
        removable: true,
        transport: "stdio",
        program: "npx",
        status: "needs_auth",
      },
      {
        name: "claude.ai Figma",
        scope: "claudeai",
        removable: false,
        transport: "claudeai",
        status: "needs_auth",
      },
      {
        name: "wiki",
        scope: "managed",
        removable: false,
        transport: "http",
        url: "https://wiki.example.com/mcp",
        status: "failed",
      },
    ];
    const BASE: Scenario = {
      available: true,
      connectors: CONNECTORS,
      search: { status: "ok", suggestions: [CONNECTABLE, KEY, LOCAL] },
    };

    const TAILLES = [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ];

    for (const { width, height } of TAILLES) {
      describe(`${width} px`, () => {
        it("liste des connecteurs : aucune violation, mentions de portée et d'accord sur l'ordinateur", async () => {
          const page = await open(BASE, width, height);
          try {
            await page.getByText("slack").first().waitFor();
            await expect(
              page.getByText("À retirer depuis claude.ai").count(),
            ).resolves.toBeGreaterThan(0);
            await expect(
              page.getByText("Lecture seule : géré par votre organisation").count(),
            ).resolves.toBeGreaterThan(0);
            await expect(page.getByRole("button", { name: /Retirer wiki/ }).count()).resolves.toBe(
              0,
            );
            await shot(page, "liste", width);
            const audit = await violations(page);
            expect(audit.violations).toEqual([]);
            expect(audit.passes).toBeGreaterThan(10);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("ordinateur non relié : l'invitation à relier, aucune violation", async () => {
          const page = await open({ ...BASE, available: false }, width, height);
          try {
            await page
              .getByText("Reliez votre ordinateur pour voir les connecteurs de Claude Code")
              .waitFor();
            await expect(
              page.getByRole("button", { name: "Ajouter un connecteur" }).count(),
            ).resolves.toBe(0);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("recherche dans le registre : « Préremplir » remplit le formulaire, sans secret, aucune violation", async () => {
          const page = await open(BASE, width, height);
          try {
            await page.getByRole("button", { name: "Ajouter un connecteur" }).click();
            const box = page.getByRole("searchbox", { name: "Chercher un connecteur" });
            await box.fill("notion");
            await page.getByRole("button", { name: "Préremplir Notion" }).waitFor();
            await shot(page, "resultats", width);
            expect((await violations(page)).violations).toEqual([]);
            await page.getByRole("button", { name: "Préremplir Notion" }).click();
            await expect(page.getByLabel("Adresse du serveur").inputValue()).resolves.toBe(
              "https://mcp.notion.example/mcp",
            );
            await expect(
              page.getByText("Les clés éventuelles se saisissent sur l'ordinateur.").count(),
            ).resolves.toBeGreaterThan(0);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("ajout au clavier : le formulaire envoie nom, transport et adresse", async () => {
          const page = await open(BASE, width, height);
          try {
            await page.getByRole("button", { name: "Ajouter un connecteur" }).click();
            await page.getByLabel("Nom du connecteur").fill("docs");
            await page.getByLabel("Adresse du serveur").fill("https://docs.example.com/mcp");
            await page.keyboard.press("Enter");
            await expect
              .poll(() =>
                page.evaluate(() => (window as unknown as { __ADDED__: unknown[] }).__ADDED__),
              )
              .toEqual([{ name: "docs", transport: "http", url: "https://docs.example.com/mcp" }]);
          } finally {
            await page.close();
          }
        }, 60_000);
      });
    }
  },
);
