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
 * Audit d'accessibilité (axe-core) de « Restreindre » un agent d'avant les permissions (#185), dans un
 * VRAI Chromium, avec le vrai CSS Tailwind et le vrai composant, en 1280 et 390 px de large. Les règles
 * WCAG 2.0 / 2.1 / 2.2 A et AA et les bonnes pratiques d'axe doivent toutes passer, y compris le
 * contraste, à chaque étape (fiche, choix, confirmation, refus, succès). Vérifie aussi le focus à
 * l'ouverture, au retour et après succès, et que l'état est écrit en texte. Ignoré sans navigateur
 * (variable OPEN_SPACE_BROWSER_EXECUTABLE, comme #126) ; avec OPEN_SPACE_SCREENSHOT_DIR, une capture
 * est écrite pour chaque écran audité.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

interface Scenario {
  /** Refus renvoyé par `restrict` ; `null` : la restriction réussit (vraie règle du domaine). */
  /** La restriction est appliquée (liste relue) AVANT que le refus ne revienne : l'agent n'est plus non restreint. */
  applyThenFail?: boolean;
  failure: { kind: "rejected"; code: string; message: string } | { kind: "unavailable" } | null;
}

/** Page de l'essai : la vraie section, une restriction qui applique la vraie règle du domaine. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentPermissionsPanel } from "@/features/organisation/ui/agent-permissions-section";
import { restrictAgent } from "@/features/organisation/domain/agent";
const scenario = window.__SCENARIO__;
window.__CALLS__ = [];
const legacy = {
  id: "ada", kind: "hired", name: "Ada", role: "Développeuse", systemPrompt: "Tu es Ada.",
  allowedTools: ["Read", "Edit", "Bash"], toolApproval: "ask_always", model: "", officeId: "o",
  appearance: { color: "#aabbcc" }, toolAccess: { mode: "inherit" }, createdAt: 1, updatedAt: 1,
};
function App() {
  const [agent, setAgent] = useState(legacy);
  const restrict = async (capabilities) => {
    window.__CALLS__.push(capabilities);
    if (scenario.failure && !scenario.applyThenFail) return { ok: false, error: scenario.failure };
    const result = restrictAgent(agent, capabilities, 2);
    setAgent(result.value);
    if (scenario.failure) return { ok: false, error: scenario.failure };
    return { ok: true, value: result.value };
  };
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Mon équipe</h1>
      <h2 className="text-xl font-bold">Fiche d'Ada</h2>
      <AgentPermissionsPanel agent={agent} restrictsAtSource={true} restrict={restrict} />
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
      path.join(UI, "restrict-agent-panel.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),

      path.join(SRC, "shared/ui/button.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("restreindre un agent : axe-core — Chromium réel", () => {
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

  const open = async (
    width: number,
    height: number,
    failure: Scenario["failure"] = null,
    applyThenFail = false,
  ) => {
    scenario = { failure, applyThenFail };
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(origin);
    return page;
  };

  const focused = (page: Page, text: string) =>
    page.evaluate((expected) => document.activeElement?.textContent?.trim() === expected, text);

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
      await page.screenshot({ path: path.join(screenshotDir, `restrict185-${name}-${width}.png`) });
    }
  };

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      it("fiche d'un agent non restreint : avertissement en texte, action « Restreindre Ada », aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("heading", { name: "Ce que Ada peut faire" }).waitFor();
          await page.getByText("ses actions ne sont pas restreintes").waitFor();
          await page.getByRole("button", { name: "Restreindre Ada" }).waitFor();
          await shot(page, "fiche", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
          expect(audit.passes).toBeGreaterThan(5);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("choix : focus sur le titre, cases étiquetées, lecture pré-cochée, « Jamais » écrit, aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          expect(await focused(page, "Choisir ce que Ada pourra faire")).toBe(true);
          const read = page.getByRole("checkbox", { name: /Lire vos fichiers/ });
          expect(await read.isChecked()).toBe(true);
          for (const name of [
            /Modifier vos fichiers/,
            /Consulter des sites web/,
            /Lancer des commandes/,
          ]) {
            expect(await page.getByRole("checkbox", { name }).isChecked()).toBe(false);
          }
          expect(await page.getByText("Jamais", { exact: true }).count()).toBe(3);
          await page.getByRole("checkbox", { name: /Lancer des commandes/ }).check();
          expect(await page.getByText("Jamais", { exact: true }).count()).toBe(2);
          await page.getByText("Vous demande avant", { exact: true }).waitFor();
          await shot(page, "choix", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("Annuler rend le focus à « Restreindre Ada » ; Retour rend le focus au titre du choix", async () => {
        const page = await open(width, height);
        try {
          const trigger = page.getByRole("button", { name: "Restreindre Ada" });
          await trigger.click();
          await page.getByRole("button", { name: "Annuler" }).click();
          expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
          await trigger.click();
          await page.getByRole("button", { name: "Continuer" }).click();
          await page.getByRole("button", { name: "Retour" }).click();
          expect(await focused(page, "Choisir ce que Ada pourra faire")).toBe(true);
          expect(await page.getByRole("checkbox", { name: /Lire vos fichiers/ }).isChecked()).toBe(
            true,
          );
        } finally {
          await page.close();
        }
      }, 60_000);

      it("confirmation : définitif, prochaine tâche, tâche en cours non concernée, aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("button", { name: "Continuer" }).click();
          expect(await focused(page, "Restreindre Ada ?")).toBe(true);
          await page.getByText(/définitive/).waitFor();
          await page.getByText(/S'applique tout de suite/).waitFor();
          expect(await page.getByText(/prochaine tâche|déjà en cours/).count()).toBe(0);
          await shot(page, "confirmation", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("succès : « Ce que Ada peut faire » reflète la politique, focus sur le titre, état annoncé", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("button", { name: "Continuer" }).click();
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page
            .getByRole("status")
            .filter({ hasText: "Les permissions de Ada sont maintenant restreintes." })
            .waitFor();
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__),
          ).toEqual([["read"]]);
          expect(await focused(page, "Ce que Ada peut faire")).toBe(true);
          expect(await page.getByLabel("Consulter des sites web").inputValue()).toBe("never");
          expect(await page.getByLabel("Lancer des commandes").inputValue()).toBe("never");
          expect(await page.getByLabel("Lire vos fichiers").inputValue()).toBe("auto");
          expect(await page.getByText("ses actions ne sont pas restreintes").count()).toBe(0);
          expect(await page.getByRole("button", { name: /Restreindre/ }).count()).toBe(0);
          await shot(page, "succes", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("refus du serveur : message en role=alert, la confirmation reste, aucune violation", async () => {
        const page = await open(width, height, {
          kind: "rejected",
          code: "agent_already_restricted",
          message: "Cet agent est déjà restreint.",
        });
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("button", { name: "Continuer" }).click();
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          const alert = page.getByRole("alert").filter({ hasText: "déjà été restreintes" });
          await alert.waitFor();
          await page.getByRole("button", { name: "Retour" }).waitFor();
          await shot(page, "refus", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("refus périmé (déjà restreint ailleurs) : le message et le focus survivent au démontage du panneau", async () => {
        const page = await open(
          width,
          height,
          {
            kind: "rejected",
            code: "agent_already_restricted",
            message: "Cet agent est déjà restreint.",
          },
          true,
        );
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("button", { name: "Continuer" }).click();
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          const alert = page.getByRole("alert").filter({ hasText: "déjà été restreintes" });
          await alert.waitFor();
          await alert.getByText(/autre onglet/).waitFor();
          await alert.getByText(/voici ce que Ada peut faire/).waitFor();
          await page.getByLabel("Consulter des sites web").waitFor();
          expect(await page.getByRole("button", { name: /Restreindre/ }).count()).toBe(0);
          expect(await focused(page, "Ce que Ada peut faire")).toBe(true);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("aucune capacité cochée : « Continuer » indisponible, avec la raison en texte", async () => {
        const page = await open(width, height);
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("checkbox", { name: /Lire vos fichiers/ }).uncheck();
          const next = page.getByRole("button", { name: "Continuer" });
          expect(await next.getAttribute("aria-disabled")).toBe("true");
          await page.getByText(/au moins une capacité/).waitFor();
          await next.click({ force: true });
          expect(await page.getByRole("button", { name: "Retour" }).count()).toBe(0);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
          await page.getByRole("checkbox", { name: /Lire vos fichiers/ }).check();
          expect(await next.getAttribute("aria-disabled")).not.toBe("true");
        } finally {
          await page.close();
        }
      }, 60_000);

      it("serveur indisponible : message en role=alert", async () => {
        const page = await open(width, height, { kind: "unavailable" });
        try {
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("button", { name: "Continuer" }).click();
          await page.getByRole("button", { name: "Restreindre Ada" }).click();
          await page.getByRole("alert").filter({ hasText: "n'a pas répondu" }).waitFor();
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
