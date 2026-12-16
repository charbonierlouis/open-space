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
 * Audit d'accessibilité (axe-core) de « Chercher un connecteur » dans le registre officiel MCP (#195),
 * dans un VRAI Chromium, avec le vrai CSS Tailwind, le vrai éditeur, le vrai cas d'usage « ajouter par
 * adresse » (sonde simulée) et un faux registre, en 1280 et 390 px : saisie, résultats, « Connecter »
 * sur un serveur OAuth (ajout + demande de liaison sans autre saisie), clé d'accès requise (« Avancé »
 * prérempli), installation locale, aucun résultat, registre indisponible (le champ adresse reste
 * utilisable). Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

interface Scenario {
  bridgeVersion: number | null;
  answer: Record<string, unknown>;
  /** Réponse du faux registre. */
  search: Record<string, unknown>;
}

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CompanyToolsEditor } from "@/features/organisation/ui/company-tools-editor";
import { AssistantVersionProvider } from "@/features/organisation/ui/assistant-restriction-context";
import { AddConnectorByAddress } from "@/features/organisation/application/add-connector-by-address";
import { FakeConnectorSearchApi } from "@/features/organisation/infrastructure/fake-connector-search-api";
import { createTool } from "@/features/organisation/domain/tool";
const scenario = window.__SCENARIO__;
window.__LINKED__ = [];
window.__ADDED__ = [];
const search = new FakeConnectorSearchApi(scenario.search);
window.__QUERIES__ = search.queries;
function App() {
  const [tools, setTools] = useState([]);
  const probe = { probe: async () => scenario.answer };
  const api = {
    add: async (draft) => {
      const created = createTool(draft);
      window.__ADDED__.push(draft);
      setTools((current) => [...current, created.value]);
      return created;
    },
  };
  const bridge = { link: (tool) => { window.__LINKED__.push(tool.id); return true; } };
  const byAddress = new AddConnectorByAddress(probe, api, bridge);
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Réglages</h1>
      <h2 className="text-xl font-bold">Outils de l'entreprise</h2>
      <AssistantVersionProvider version={scenario.bridgeVersion}>
        <CompanyToolsEditor
          tools={tools}
          links={{ bridgeLinked: true, reports: {} }}
          onConnect={async () => null}
          onAdd={async (draft, tool) => { window.__ADDED__.push(draft); setTools((c) => [...c, tool]); return null; }}
          onLink={(tool) => { window.__LINKED__.push(tool.id); return null; }}
          onRemove={async () => null}
          byAddress={byAddress}
          connectorSearch={search}
          confirmRemoval
        />
      </AssistantVersionProvider>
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
      path.join(UI, "company-tools-editor.tsx"),
      path.join(UI, "tool-switch.tsx"),
      path.join(UI, "connector-form-panel.tsx"),
      path.join(UI, "connector-search-panel.tsx"),
      path.join(UI, "tool-form-parts.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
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
          `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="bg-white text-[#1C1B22]"><div id="root"></div><script>window.__SCENARIO__ = ${JSON.stringify(scenario).replaceAll("<", "\\u003c")};</script><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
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
    const BASE: Scenario = {
      bridgeVersion: 20,
      answer: { outcome: "oauth", transport: "http" },
      search: { status: "ok", suggestions: [CONNECTABLE, KEY, LOCAL] },
    };

    const TAILLES = [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ];

    const start = async (page: Page) => {
      await page.getByRole("button", { name: "Ajouter un autre connecteur" }).click();
      return page.getByRole("searchbox", { name: "Chercher un connecteur" });
    };

    const added = (page: Page) =>
      page.evaluate(() => (window as unknown as { __ADDED__: unknown[] }).__ADDED__);

    for (const { width, height } of TAILLES) {
      describe(`${width} px`, () => {
        it("saisie : le champ de recherche est là, rien n'est listé, aucune violation", async () => {
          const page = await open(BASE, width, height);
          try {
            const field = await start(page);
            await field.waitFor();
            expect(await page.getByRole("list", { name: "Connecteurs trouvés" }).count()).toBe(0);
            expect(await field.getAttribute("maxlength")).toBe("80");
            await shot(page, "saisie", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("résultats : nom, description en texte, « non vérifié par Open Space », boutons nommés", async () => {
          const page = await open(BASE, width, height);
          try {
            const field = await start(page);
            await field.fill("notion");
            const list = page.getByRole("list", { name: "Connecteurs trouvés" });
            await list.waitFor();
            expect(await list.getByRole("listitem").count()).toBe(3);
            await page.getByRole("status").filter({ hasText: "3 résultats" }).waitFor();
            expect(await page.getByText("non vérifié par Open Space").count()).toBe(3);
            // La description du registre est du texte : aucune balise n'est interprétée.
            expect(await list.getByText("<b>gras</b>", { exact: false }).count()).toBe(1);
            expect(await list.locator("b, a").count()).toBe(0);
            expect(await page.getByRole("button", { name: "Connecter Notion" }).isVisible()).toBe(
              true,
            );
            expect(await page.getByText("Installation locale (Avancé)").isVisible()).toBe(true);
            expect(await page.getByRole("button", { name: /Paquet local/ }).count()).toBe(0);
            expect(
              (await page.getByRole("button", { name: "Connecter Notion" }).boundingBox())!.height,
            ).toBeGreaterThanOrEqual(44);
            await shot(page, "resultats", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("« Connecter » sur un serveur OAuth : ajout puis demande de liaison, sans autre saisie", async () => {
          const page = await open(BASE, width, height);
          try {
            const field = await start(page);
            await field.fill("notion");
            await page.getByRole("button", { name: "Connecter Notion" }).click();
            await page
              .getByRole("form", { name: "Ajouter un connecteur" })
              .waitFor({ state: "detached" });
            expect(
              await page.evaluate(() => (window as unknown as { __LINKED__: string[] }).__LINKED__),
            ).toEqual(["notion"]);
            expect(await added(page)).toMatchObject([{ name: "Notion" }]);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("clé d'accès requise : « Avancé › Clé d'accès » prérempli, rien n'est ajouté", async () => {
          const page = await open(BASE, width, height);
          try {
            const field = await start(page);
            await field.fill("cle");
            await page.getByRole("button", { name: "Connecter Api Cle" }).click();
            const details = page.locator("details", { hasText: "Avancé" });
            expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
            expect(await page.getByRole("radio", { name: /Clé d'accès/ }).isChecked()).toBe(true);
            expect(
              await page.getByRole("textbox", { name: "Adresse du serveur" }).inputValue(),
            ).toBe("https://cle.example/mcp");
            expect(await added(page)).toEqual([]);
            // L'en-tête attendu par le serveur est rappelé dans « Avancé » (saisie de la clé sur l'ordinateur).
            expect(await details.getByText("indiquez l'en-tête : X-Api-Key").count()).toBe(1);
            await shot(page, "cle", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("aucun résultat : message annoncé, aucune violation", async () => {
          const page = await open(
            { ...BASE, search: { status: "ok", suggestions: [] } },
            width,
            height,
          );
          try {
            const field = await start(page);
            await field.fill("zzz");
            await page.getByRole("status").filter({ hasText: "Aucun connecteur trouvé" }).waitFor();
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("registre indisponible : message, et le champ adresse reste utilisable", async () => {
          const page = await open({ ...BASE, search: { status: "unavailable" } }, width, height);
          try {
            const field = await start(page);
            await field.fill("notion");
            await page
              .getByText("Le registre ne répond pas : collez l'adresse du serveur à la place.")
              .first()
              .waitFor();
            const address = page.getByRole("textbox", { name: "Adresse du serveur" });
            await address.fill("https://mcp.exemple.fr/mcp");
            await page.getByRole("button", { name: "Connecter", exact: true }).click();
            await page
              .getByRole("form", { name: "Ajouter un connecteur" })
              .waitFor({ state: "detached" });
            expect(await added(page)).toHaveLength(1);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("registre indisponible : aucune violation", async () => {
          const page = await open({ ...BASE, search: { status: "unavailable" } }, width, height);
          try {
            const field = await start(page);
            await field.fill("notion");
            await page.getByText("Le registre ne répond pas").first().waitFor();
            await shot(page, "indisponible", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);
      });
    }
  },
);
