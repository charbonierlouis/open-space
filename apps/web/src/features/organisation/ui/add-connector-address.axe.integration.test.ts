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
 * Audit d'accessibilité (axe-core) de « Ajouter un autre connecteur » par adresse (#194), dans un
 * VRAI Chromium, avec le vrai CSS Tailwind, le vrai éditeur et le vrai cas d'usage (sonde simulée),
 * en 1280 et 390 px : saisie, vérification, prêt à connecter, erreur sur le champ, clé requise
 * (« Avancé » ouvert), « Avancé » ouvert, assistant ancien. Vérifie aussi que « Avancé » est fermé
 * par défaut, que la commande locale et le plugin n'y sont visibles qu'ouvert, et que l'erreur est
 * reliée au champ. Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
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
  /** Réponse de la sonde simulée. */
  answer: Record<string, unknown>;
  /** Durée de la sonde simulée (ms), pour observer l'état « vérification… ». */
  probeDelay: number;
}

/** Page de l'essai : le vrai éditeur, le vrai cas d'usage « ajouter par adresse », un bridge simulé. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CompanyToolsEditor } from "@/features/organisation/ui/company-tools-editor";
import { AssistantVersionProvider } from "@/features/organisation/ui/assistant-restriction-context";
import { AddConnectorByAddress } from "@/features/organisation/application/add-connector-by-address";
import { createTool } from "@/features/organisation/domain/tool";
const scenario = window.__SCENARIO__;
window.__LINKED__ = [];
window.__METHODS__ = [];
window.__ADDED__ = [];
function App() {
  const [tools, setTools] = useState([]);
  const probe = {
    probe: async () => {
      await new Promise((resolve) => setTimeout(resolve, scenario.probeDelay));
      return scenario.answer;
    },
  };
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
          onLink={(tool, method) => { window.__LINKED__.push(tool.id); window.__METHODS__.push(method ?? null); return null; }}
          onRemove={async () => null}
          byAddress={byAddress}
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
      path.join(UI, "tool-form-parts.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)(
  "ajout d'un connecteur par adresse (#194) : axe-core — Chromium réel",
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
          path: path.join(screenshotDir, `connecteurs194-${name}-${width}.png`),
        });
      }
    };

    const OPEN: Scenario = {
      bridgeVersion: 20,
      probeDelay: 0,
      answer: { outcome: "open", transport: "http", serverName: "Exemple" },
    };
    const OAUTH: Scenario = { ...OPEN, answer: { outcome: "oauth", transport: "http" } };

    const TAILLES = [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ];
    const ADDRESS = "https://mcp.exemple.fr/mcp";

    const start = async (page: Page) => {
      await page.getByRole("button", { name: "Ajouter un autre connecteur" }).click();
      return page.getByRole("textbox", { name: "Adresse du serveur" });
    };

    for (const { width, height } of TAILLES) {
      describe(`${width} px`, () => {
        it("saisie : un seul champ, « Avancé » fermé, commande locale et plugin cachés, aucune violation", async () => {
          const page = await open(OPEN, width, height);
          try {
            const field = await start(page);
            await field.waitFor();
            expect(await page.getByRole("textbox").count()).toBeGreaterThanOrEqual(1);
            // Aucun autre champ n'est demandé tant que l'adresse n'est pas détectée.
            expect(await page.getByRole("textbox", { name: /Nom/ }).count()).toBe(0);
            const details = page.locator("details", { hasText: "Avancé" });
            expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
            expect(await page.getByText("Commande", { exact: true }).isVisible()).toBe(false);
            expect(
              await page.getByRole("button", { name: "Ajouter un plugin local" }).isVisible(),
            ).toBe(false);
            expect(
              await page.getByRole("button", { name: "Connecter", exact: true }).boundingBox(),
            ).toMatchObject({});
            expect(
              (await page.getByRole("button", { name: "Connecter", exact: true }).boundingBox())!
                .height,
            ).toBeGreaterThanOrEqual(44);
            await shot(page, "saisie", width);
            const audit = await violations(page);
            expect(audit.violations).toEqual([]);
            expect(audit.passes).toBeGreaterThan(5);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("vérification annoncée (role=status), puis prêt : nom modifiable et domaine, aucune violation", async () => {
          const page = await open({ ...OPEN, probeDelay: 2_500 }, width, height);
          try {
            const field = await start(page);
            await field.fill(ADDRESS);
            await page
              .getByRole("status")
              .filter({ hasText: "Vérification de l'adresse" })
              .waitFor();
            expect(
              await page
                .getByRole("button", { name: "Vérification…" })
                .getAttribute("aria-disabled"),
            ).toBe("true");
            await shot(page, "verification", width);
            expect((await violations(page)).violations).toEqual([]);
            await page
              .getByRole("status")
              .filter({ hasText: "Serveur détecté : mcp.exemple.fr" })
              .waitFor({ timeout: 10_000 });
            const name = page.getByRole("textbox", { name: "Nom du connecteur" });
            expect(await name.inputValue()).toBe("Exemple");
            await shot(page, "pret", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("« Connecter » sur un serveur OAuth : ajoute puis lie, sans autre champ", async () => {
          const page = await open(OAUTH, width, height);
          try {
            const field = await start(page);
            await field.fill(ADDRESS);
            await page.getByRole("button", { name: "Connecter", exact: true }).click();
            await page
              .getByRole("form", { name: "Ajouter un connecteur" })
              .waitFor({ state: "detached" });
            expect(
              await page.evaluate(() => (window as unknown as { __LINKED__: string[] }).__LINKED__),
            ).toEqual(["mcp-exemple-fr"]);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("clé requise : « Avancé » s'ouvre, adresse préremplie, rien n'est ajouté, aucune violation", async () => {
          const page = await open(
            { ...OPEN, answer: { outcome: "key_required", transport: "http" } },
            width,
            height,
          );
          try {
            const field = await start(page);
            await field.fill(ADDRESS);
            await page.getByRole("button", { name: "Connecter", exact: true }).click();
            await page.getByRole("status").filter({ hasText: "clé d'accès" }).waitFor();
            const details = page.locator("details", { hasText: "Avancé" });
            expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
            expect(await field.inputValue()).toBe(ADDRESS);
            expect(await page.getByRole("radio", { name: /Clé d'accès/ }).isChecked()).toBe(true);
            expect(
              await page.evaluate(() => (window as unknown as { __ADDED__: unknown[] }).__ADDED__),
            ).toEqual([]);
            // Jamais de champ pour saisir la clé dans la page.
            expect(await page.locator("input[type=password]").count()).toBe(0);
            await shot(page, "cle", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("clé requise puis « Connecter » : transport détecté gardé et clé imposée (access_key)", async () => {
          const page = await open(
            { ...OPEN, answer: { outcome: "key_required", transport: "sse" } },
            width,
            height,
          );
          try {
            const field = await start(page);
            await field.fill(ADDRESS);
            await page.getByRole("button", { name: "Connecter", exact: true }).click();
            await page.getByRole("status").filter({ hasText: "clé d'accès" }).waitFor();
            await page.getByRole("button", { name: "Connecter", exact: true }).click();
            await page
              .getByRole("form", { name: "Ajouter un connecteur" })
              .waitFor({ state: "detached" });
            const seen = await page.evaluate(() => {
              const w = window as unknown as {
                __ADDED__: { transport: string }[];
                __METHODS__: unknown[];
              };
              return { transports: w.__ADDED__.map((d) => d.transport), methods: w.__METHODS__ };
            });
            expect(seen).toEqual({ transports: ["sse"], methods: ["access_key"] });
          } finally {
            await page.close();
          }
        }, 60_000);

        it("adresse refusée : message relié au champ (aria-invalid, aria-describedby), rien n'ajouté", async () => {
          const page = await open({ ...OPEN, answer: { outcome: "not_mcp" } }, width, height);
          try {
            const field = await start(page);
            await field.fill(ADDRESS);
            await page.getByRole("button", { name: "Connecter", exact: true }).click();
            await page.getByText("pas un serveur MCP").waitFor();
            expect(await field.getAttribute("aria-invalid")).toBe("true");
            const describedBy = await field.getAttribute("aria-describedby");
            expect(await page.locator(`[id="${describedBy}"]`).textContent()).toMatch(
              /pas un serveur MCP/,
            );
            expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
            expect(
              await page.evaluate(() => (window as unknown as { __ADDED__: unknown[] }).__ADDED__),
            ).toEqual([]);
            await shot(page, "erreur", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("« Avancé » ouvert : commande locale avec avertissement et plugin local, aucune violation", async () => {
          const page = await open(OPEN, width, height);
          try {
            await start(page);
            await page.locator("summary", { hasText: "Avancé" }).click();
            await page.getByRole("radio", { name: /Commande locale/ }).check();
            await page.getByRole("textbox", { name: "Commande" }).waitFor();
            await page.getByText("sera exécutée sur votre ordinateur").waitFor();
            expect(
              await page.getByRole("button", { name: "Ajouter un plugin local" }).isVisible(),
            ).toBe(true);
            await shot(page, "avance", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("assistant ancien : le choix du mode reste dans « Avancé », aucune violation", async () => {
          const page = await open({ ...OPEN, bridgeVersion: 19 }, width, height);
          try {
            const field = await start(page);
            await field.waitFor();
            await page.locator("summary", { hasText: "Avancé" }).click();
            await page.getByRole("radio", { name: /Se connecter avec le service/ }).waitFor();
            expect(await page.getByRole("textbox", { name: "Nom du connecteur" }).isVisible()).toBe(
              true,
            );
            await shot(page, "ancien", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);
      });
    }
  },
);
