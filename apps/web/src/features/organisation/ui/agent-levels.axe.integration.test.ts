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
 * Audit d'accessibilité (axe-core) du réglage des droits d'un agent restreint (#203), dans un VRAI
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

/** Page de l'essai : la vraie section d'un agent restreint, `setPermissions` applique la vraie règle du domaine. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentPermissionsPanel } from "@/features/organisation/ui/agent-permissions-section";
import { toolPolicyForLevels } from "@/features/organisation/domain/tool-policy";
const scenario = window.__SCENARIO__;
window.__CALLS__ = [];
const base = {
  id: "ada", kind: "hired", name: "Ada", role: "Développeuse", systemPrompt: "Tu es Ada.",
  model: "", officeId: "o", appearance: { color: "#aabbcc" }, toolAccess: { mode: "inherit" },
  createdAt: 1, updatedAt: 1,
};
const CONNECTORS = [
  { id: "atlassian", kind: "connector", name: "Atlassian", transport: "http", url: "https://a.example.com/mcp" },
  { id: "docs", kind: "connector", name: "Documentation", transport: "http", url: "https://d.example.com/mcp" },
];
const start = { read: "auto", edit: "ask", web: "never", commands: "ask" };
function App() {
  const [agent, setAgent] = useState({
    ...base,
    ...toolPolicyForLevels(start),
    skillLevels: { "jira-ticket-analysis": "auto", "autre-skill": "ask" },
  });
  const setPermissions = async (change) => {
    window.__CALLS__.push(change.levels ?? change);
    if (scenario.failure) return { ok: false, error: scenario.failure };
    const next = {
      ...agent,
      ...(change.levels ? toolPolicyForLevels(change.levels) : {}),
      ...(change.connectorLevels ? { connectorLevels: change.connectorLevels } : {}),
      ...(change.skillLevels ? { skillLevels: change.skillLevels } : {}),
    };
    setAgent(next);
    return { ok: true, value: next };
  };
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Mon équipe</h1>
      <h2 className="text-xl font-bold">Fiche d'Ada</h2>
      <AgentPermissionsPanel agent={agent} restrictsAtSource={true} connectors={CONNECTORS} restrict={async () => ({ ok: false, error: { kind: "unavailable" } })} setPermissions={setPermissions} />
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
      path.join(UI, "agent-permissions-section.tsx"),
      path.join(UI, "agent-levels-editor.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("régler les droits d'un agent : axe-core — Chromium réel", () => {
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
      await page.screenshot({ path: path.join(screenshotDir, `levels203-${name}-${width}.png`) });
    }
  };

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      it("fiche : un sélecteur étiqueté par capacité, sans Automatique pour le web, Enregistrer désactivé", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("heading", { name: "Ce que Ada peut faire" }).waitFor();
          const commands = page.getByLabel("Lancer des commandes");
          expect(await commands.inputValue()).toBe("ask");
          expect(
            await page.getByLabel("Consulter des sites web").locator("option").allTextContents(),
          ).toEqual(["Jamais", "Vous demande avant"]);
          expect(await commands.locator("option").allTextContents()).toEqual([
            "Jamais",
            "Vous demande avant",
            "Automatique",
          ]);
          const save = page.getByRole("button", { name: "Enregistrer" });
          expect(await save.getAttribute("aria-disabled")).toBe("true");
          await shot(page, "fiche", width);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("fiche : une ligne par connecteur, défaut « Automatique pour la lecture seule », enregistrement d'un connecteur", async () => {
        const page = await open(width, height);
        try {
          const jira = page.getByLabel("Atlassian");
          expect(await jira.inputValue()).toBe("default");
          expect(await jira.locator("option").allTextContents()).toEqual([
            "Automatique pour la lecture seule",
            "Jamais",
            "Vous demande avant",
            "Automatique",
          ]);
          await shot(page, "connecteurs", width);
          expect((await violations(page)).violations).toEqual([]);
          await jira.selectOption("auto");
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await page
            .getByRole("status")
            .filter({ hasText: "session en cours garde les siens" })
            .waitFor();
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__),
          ).toEqual([{ connectorLevels: { atlassian: "auto" } }]);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("fiche : section Skills des skills réglées, retrait d'une skill, enregistrement, aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("group", { name: "Skills" }).waitFor();
          const jira = page.getByLabel("jira-ticket-analysis", { exact: true });
          expect(await jira.inputValue()).toBe("auto");
          expect(await jira.locator("option").allTextContents()).toEqual([
            "Jamais",
            "Vous demande avant",
            "Automatique",
          ]);
          await shot(page, "skills", width);
          expect((await violations(page)).violations).toEqual([]);
          await page
            .getByRole("button", { name: "Retirer le réglage de jira-ticket-analysis" })
            .click();
          expect(await page.getByLabel("jira-ticket-analysis", { exact: true }).count()).toBe(0);
          await page.getByLabel("autre-skill", { exact: true }).selectOption("never");
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await page
            .getByRole("status")
            .filter({ hasText: "Les droits de Ada sont enregistrés" })
            .waitFor();
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__),
          ).toEqual([{ skillLevels: { "autre-skill": "never" } }]);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("fiche : retrait d'une skill au clavier, le focus reste sur un bouton Retirer et le retrait est annoncé", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("group", { name: "Skills" }).waitFor();
          const retirer = (name: string) =>
            page.getByRole("button", { name: `Retirer le réglage de ${name}` });
          await retirer("autre-skill").focus();
          await page.keyboard.press("Enter");
          expect(
            await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
          ).toBe("Retirer le réglage de jira-ticket-analysis");
          await page
            .locator("[aria-live=polite]")
            .filter({ hasText: "Réglage de la skill autre-skill retiré" })
            .waitFor({ state: "attached" });
          await page.keyboard.press("Space");
          expect(await page.evaluate(() => document.activeElement?.textContent)).toBe(
            "Enregistrer",
          );
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("fiche : l'annonce du retrait disparaît à la modification suivante et à l'enregistrement", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("group", { name: "Skills" }).waitFor();
          const announced = (text: string) =>
            page.evaluate(
              (t) =>
                [...document.querySelectorAll("[aria-live=polite]")].some((el) =>
                  el.textContent?.includes(t),
                ),
              text,
            );
          await page.getByRole("button", { name: "Retirer le réglage de autre-skill" }).click();
          expect(await announced("Réglage de la skill autre-skill retiré")).toBe(true);
          await page.getByLabel("Lancer des commandes").selectOption("auto");
          expect(await announced("Réglage de la skill autre-skill retiré")).toBe(false);
          await page
            .getByRole("button", { name: "Retirer le réglage de jira-ticket-analysis" })
            .click();
          expect(await announced("Réglage de la skill jira-ticket-analysis retiré")).toBe(true);
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await page
            .getByRole("status")
            .filter({ hasText: "Les droits de Ada sont enregistrés" })
            .waitFor();
          expect(await announced("Réglage de la skill jira-ticket-analysis retiré")).toBe(false);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("Automatique pour les commandes : avertissement en texte, aucune violation ; enregistrement confirmé", async () => {
        const page = await open(width, height);
        try {
          await page.getByLabel("Lancer des commandes").selectOption("auto");
          await page
            .getByText(/Ada lancera des commandes sans vous demander, avec tous vos droits/)
            .waitFor();
          await shot(page, "avertissement", width);
          expect((await violations(page)).violations).toEqual([]);
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await page
            .getByRole("status")
            .filter({ hasText: "session en cours garde les siens" })
            .waitFor();
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__),
          ).toEqual([{ read: "auto", edit: "ask", web: "never", commands: "auto" }]);
          expect(
            await page.getByRole("button", { name: "Enregistrer" }).getAttribute("aria-disabled"),
          ).toBe("true");
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("tout sur Jamais : Enregistrer indisponible, raison en texte", async () => {
        const page = await open(width, height);
        try {
          await page.getByLabel("Lire vos fichiers").selectOption("never");
          await page.getByLabel("Modifier vos fichiers").selectOption("never");
          await page.getByLabel("Lancer des commandes").selectOption("never");
          await page.getByText(/au moins une capacité/).waitFor();
          await page.getByRole("button", { name: "Enregistrer" }).click({ force: true });
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__),
          ).toEqual([]);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("refus du serveur : message en role=alert, aucune violation", async () => {
        const page = await open(width, height, {
          kind: "rejected",
          code: "ceo_locked",
          message: "Verrouillé.",
        });
        try {
          await page.getByLabel("Modifier vos fichiers").selectOption("never");
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await page.getByRole("alert").filter({ hasText: "CEO" }).waitFor();
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
