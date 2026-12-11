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
import type { DiscoveryReport } from "../domain/tool-import";

/**
 * Audit d'accessibilité (axe-core) de la boîte « Importer depuis mon Claude » (#148), dans un VRAI
 * Chromium, avec le vrai CSS Tailwind et le vrai composant, en 1280 et 390 px de large. Les règles
 * WCAG 2.0 / 2.1 / 2.2 A et AA et les bonnes pratiques d'axe doivent toutes passer, y compris le
 * contraste. Ignoré sans navigateur (variable OPEN_SPACE_BROWSER_EXECUTABLE, comme #153) ; avec
 * OPEN_SPACE_SCREENSHOT_DIR, une capture est écrite pour chaque écran audité.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const require = createRequire(import.meta.url);

const FULL: DiscoveryReport = {
  sources: [
    { source: "claude_code_user", state: "ok" },
    { source: "claude_code_project", state: "ok" },
    { source: "claude_code_project", state: "invalid", project: "site-vitrine" },
    { source: "claude_code_plugins", state: "ok" },
    { source: "claude_desktop", state: "absent" },
  ],
  entries: [
    {
      entryId: "e-github",
      origins: [{ source: "claude_code_user" }, { source: "claude_code_project", project: "api" }],
      secretCount: 3,
      storableSecretCount: 1,
      importable: true,
      tool: {
        id: "github",
        kind: "connector",
        name: "GitHub",
        transport: "http",
        url: "https://api.githubcopilot.com/mcp/",
      },
    },
    {
      entryId: "e-fichiers",
      origins: [{ source: "claude_code_user" }],
      secretCount: 0,
      storableSecretCount: 0,
      importable: true,
      tool: {
        id: "fichiers",
        kind: "connector",
        name: "Fichiers du projet",
        transport: "stdio",
        command: "npx -y @modelcontextprotocol/server-filesystem",
      },
    },
    {
      entryId: "e-doublon",
      origins: [{ source: "claude_code_user" }],
      secretCount: 0,
      storableSecretCount: 0,
      importable: true,
      tool: {
        id: "docs",
        kind: "connector",
        name: "Documentation",
        transport: "http",
        url: "https://docs.example.com/mcp",
      },
    },
    {
      entryId: "e-piege",
      origins: [{ source: "claude_code_project", project: "api" }],
      secretCount: 1,
      storableSecretCount: 0,
      importable: false,
      refusal: "secret_in_args",
      kind: "connector",
      name: "Serveur à jeton",
      transport: "stdio",
    },
    {
      entryId: "e-plugin",
      origins: [{ source: "claude_code_plugins" }],
      secretCount: 0,
      storableSecretCount: 0,
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "outils-equipe",
      plugin: "outils-equipe@marche-interne",
      pluginVersion: "1.4.0",
    },
  ],
  truncated: true,
};

const EMPTY: DiscoveryReport = {
  sources: [
    { source: "claude_code_user", state: "absent" },
    { source: "claude_code_project", state: "unreadable" },
    { source: "claude_code_plugins", state: "too_large" },
    { source: "claude_desktop", state: "invalid" },
  ],
  entries: [],
  truncated: false,
};

type Scenario = {
  mode: "answer" | "refuse" | "silent";
  report: DiscoveryReport;
  existing: unknown[];
  failing: string[];
};

/** Page de l'essai : le vrai composant, un faux bridge en mémoire, le même CSS que l'application. */
const HARNESS = `
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ClaudeImportSection } from "@/features/organisation/ui/claude-import-section";
const scenario = window.__SCENARIO__;
const listeners = new Set();
const emit = (notice) => { for (const listener of [...listeners]) listener(notice); };
const bridge = {
  discover() {
    if (scenario.mode === "refuse") return false;
    if (scenario.mode === "silent") return true;
    setTimeout(() => emit({ type: "discovered", report: scenario.report }), 20);
    return true;
  },
  storeSecrets(requestId, entries) {
    setTimeout(() => emit({
      type: "secrets_stored",
      requestId,
      results: entries.map((entry) => ({ ...entry, outcome: "stored" })),
    }), 20);
    return true;
  },
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
};
const target = {
  add: async (draft) => scenario.failing.includes(draft.id) ? { message: "Le serveur a refusé cet outil." } : null,
};
function App() {
  const [available, setAvailable] = useState(true);
  useEffect(() => { window.__setAvailable = setAvailable; }, []);
  return (
    <main className="p-6">
      <h1 className="text-xl font-bold">Outils de l'entreprise</h1>
      <ClaudeImportSection access={{ available, bridge }} existing={scenario.existing} target={target} />
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources du composant. */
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
      "features/organisation/ui/claude-import-section.tsx",
      "shared/ui/sub-dialog.tsx",
      "shared/ui/icons.tsx",
      "shared/ui/focus-ring.ts",
    ].map((file) => readFile(path.join(SRC, file), "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)(
  "boîte « Importer depuis mon Claude » : axe-core — Chromium réel",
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
          `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Outils de l'entreprise</title><style>${css}</style></head><body class="bg-white text-[#1C1B22]"><div id="root"></div><script>window.__SCENARIO__ = ${JSON.stringify(scenario).replaceAll("<", "\\u003c")};</script><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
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

    const open = async (width: number, height: number, next: Partial<Scenario> = {}) => {
      scenario = { mode: "answer", report: FULL, existing: [], failing: [], ...next };
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto(origin);
      return page;
    };

    /** Violations axe de la page entière (la boîte ouverte rend le reste inerte). */
    const violations = async (page: Page) => {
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
        await page.screenshot({ path: path.join(screenshotDir, `import148-${name}-${width}.png`) });
      }
    };

    const TAILLES = [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ];

    for (const { width, height } of TAILLES) {
      describe(`${width} px`, () => {
        it("liste groupée : aucune violation, avec focus, Échap et clavier", async () => {
          const page = await open(width, height, {
            existing: [
              {
                id: "documentation",
                kind: "connector",
                name: "Documentation",
                transport: "http",
                url: "https://docs.example.com/mcp",
              },
            ],
          });
          try {
            const trigger = page.getByRole("button", { name: "Importer depuis mon Claude" });
            await trigger.focus();
            await trigger.click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            await dialog.getByRole("heading", { name: "Claude Desktop" }).waitFor();
            // Focus piégé dans la boîte, puis sélection au clavier (Espace).
            expect(
              await page.evaluate(() => document.activeElement?.closest("dialog") !== null),
            ).toBe(true);
            const github = dialog.getByRole("checkbox", { name: /^GitHub/ });
            await github.focus();
            await page.keyboard.press("Space");
            await expect(github.isChecked()).resolves.toBe(true);
            // Une entrée refusée et un doublon ne se cochent pas.
            await expect(
              dialog.getByRole("checkbox", { name: /^Serveur à jeton/ }).isDisabled(),
            ).resolves.toBe(true);
            await expect(
              dialog.getByRole("checkbox", { name: /^Documentation/ }).isDisabled(),
            ).resolves.toBe(true);
            // Rien d'autre n'est coché par défaut.
            await expect(
              dialog.getByRole("checkbox", { name: /^Fichiers du projet/ }).isChecked(),
            ).resolves.toBe(false);
            await expect(
              dialog
                .getByRole("checkbox", { name: /Les garder dans le coffre local : GitHub/ })
                .first()
                .isChecked(),
            ).resolves.toBe(false);
            await shot(page, "liste", width);
            const audit = await violations(page);
            expect(audit.violations).toEqual([]);
            expect(audit.passes).toBeGreaterThan(10);
            // Échap ferme et rend le focus au bouton.
            await page.keyboard.press("Escape");
            await dialog.waitFor({ state: "detached" });
            expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("garder les secrets, import partiel puis résultat : aucune violation", async () => {
          const page = await open(width, height, { failing: ["fichiers"] });
          try {
            await page.getByRole("button", { name: "Importer depuis mon Claude" }).click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            await dialog.getByRole("heading", { name: "Claude Desktop" }).waitFor();
            await dialog.getByRole("checkbox", { name: /^GitHub/ }).check();
            await dialog.getByRole("checkbox", { name: /^Fichiers du projet/ }).check();
            await dialog
              .getByRole("checkbox", { name: /Les garder dans le coffre local : GitHub/ })
              .check();
            await shot(page, "selection", width);
            expect((await violations(page)).violations).toEqual([]);
            await dialog.getByRole("button", { name: "Importer 2 outils" }).click();
            await dialog
              .getByText("Secrets rangés dans le coffre local", { exact: false })
              .waitFor();
            await shot(page, "resultat", width);
            const audit = await violations(page);
            expect(audit.violations).toEqual([]);
            await expect(
              dialog.getByText("Non ajouté : Le serveur a refusé cet outil.").isVisible(),
            ).resolves.toBe(true);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("état vide et sources en erreur : aucune violation", async () => {
          const page = await open(width, height, { report: EMPTY });
          try {
            await page.getByRole("button", { name: "Importer depuis mon Claude" }).click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            // Le texte est aussi dans la région vocale permanente (sr-only) : on attend la ligne visible.
            await dialog
              .getByText("Aucun connecteur ni plugin trouvé dans Claude Code ou Claude Desktop")
              .first()
              .waitFor({ state: "attached" });
            await shot(page, "vide", width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("région vocale permanente, focus conservé au réessai et aux couleurs des états", async () => {
          const page = await open(width, height, { report: EMPTY });
          try {
            await page.getByRole("button", { name: "Importer depuis mon Claude" }).click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            // Une seule région d'annonce, présente dès l'ouverture (une région insérée avec son texte n'est pas annoncée).
            const status = dialog.getByRole("status");
            await expect(status.count()).resolves.toBe(1);
            await dialog.getByText("fichier introuvable").waitFor();
            await expect(status.textContent()).resolves.toContain("Aucun connecteur ni plugin");
            // « absent » est discret ; les vraies erreurs gardent la couleur d'alerte.
            const color = (text: string) =>
              dialog.getByText(text).evaluate((el) => getComputedStyle(el).color);
            const warning = await color("format invalide");
            expect(await color("fichier introuvable")).not.toBe(warning);
            expect(await color("illisible")).toBe(warning);
            expect(await color("trop volumineux")).toBe(warning);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("le focus reste dans la boîte quand « Réessayer » disparaît", async () => {
          const page = await open(width, height, { mode: "refuse" });
          try {
            await page.getByRole("button", { name: "Importer depuis mon Claude" }).click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            const retry = dialog.getByRole("button", { name: "Réessayer" });
            await retry.focus();
            await retry.click();
            await dialog.getByRole("alert").waitFor();
            expect(
              await page.evaluate(
                () =>
                  document.activeElement?.closest("dialog") !== null &&
                  document.activeElement?.tagName !== "DIALOG",
              ),
            ).toBe(true);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("l'import devient indisponible boîte ouverte : message, et focus rendu à la fermeture", async () => {
          const page = await open(width, height);
          try {
            await page.getByRole("button", { name: "Importer depuis mon Claude" }).click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            await dialog.getByRole("heading", { name: "Claude Desktop" }).waitFor();
            await page.evaluate(() =>
              (window as unknown as { __setAvailable: (v: boolean) => void }).__setAvailable(false),
            );
            await dialog.getByRole("alert").waitFor();
            await dialog.getByRole("button", { name: "Fermer" }).last().click();
            await dialog.waitFor({ state: "detached" });
            expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
          } finally {
            await page.close();
          }
        }, 60_000);

        it("bridge injoignable : aucune violation", async () => {
          const page = await open(width, height, { mode: "refuse" });
          try {
            await page.getByRole("button", { name: "Importer depuis mon Claude" }).click();
            const dialog = page.getByRole("dialog", { name: "Importer depuis mon Claude" });
            await dialog.getByRole("alert").waitFor();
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
