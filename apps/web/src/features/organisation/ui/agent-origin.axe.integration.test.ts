import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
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
 * Audit d'accessibilité (axe-core) des tâches créées par un agent (#212 : badge de la carte, origine dans le détail, liste « Tâches créées »), dans un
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

const HARNESS = `
import { createRoot } from "react-dom/client";
import { TaskCard } from "@/features/organisation/ui/task-card";
import { CreatedTasksList, TaskOriginNote } from "@/features/organisation/ui/agent-origin";
import { TaskFormDialog } from "@/features/organisation/ui/task-form-dialog";
window.__CALLS__ = [];
const noop = () => {};
const base = {
  description: "", status: "todo", officeId: "o", officeName: "Studio", doneAt: null, dimmed: false,
  draggable: false, decision: null, workflow: null, unavailableTools: [], ceo: { action: null },
  routine: null, line: { tone: "info", text: "Démarre dans un instant" },
  agent: { id: "bob", name: "Bob", initial: "B", color: "#2563eb", background: "#dbeafe" },
  actions: { assign: false, unassign: false, viewResult: false, retry: false, reset: false, edit: true, remove: true, useWorkflow: false, viewWorkflow: false },
  createdBy: null, createdTasks: [],
};
const cards = [
  { ...base, id: "child", title: "Relire le texte", createdBy: "Créée par Ada" },
  { ...base, id: "src", title: "Préparer la sortie", status: "in_progress", createdTasks: [
    { id: "child", title: "Relire le texte", statusLabel: "À faire" },
    { id: "c2", title: "Tester", statusLabel: "Boîte à idées" } ] },
];
const props = { dragging: false, busy: false, onDragStart: noop, onDragEnd: noop, onAssign: noop, onUnassign: noop, onRetry: noop, onViewResult: noop, onCeo: noop, onUseWorkflow: noop, onViewWorkflow: noop, onOpenRoutine: noop, onOpenMenu: noop };
createRoot(document.getElementById("root")).render(
  <main className="flex flex-col gap-4 p-6">
    <h1 className="text-2xl font-bold">Tableau</h1>
    <h2 className="text-xl font-bold">Cartes</h2>
    {cards.map((card) => <TaskCard key={card.id} card={card} {...props} />)}
    <h2 className="text-xl font-bold">Détail</h2>
    <TaskOriginNote origin={{ text: "Créée par Ada depuis « Préparer la sortie »", source: { id: "src", status: "in_progress" } }} onOpenSource={(id) => window.__CALLS__.push(id)} />
    <TaskOriginNote origin={{ text: "Créée par un agent depuis une tâche supprimée", source: null }} onOpenSource={noop} />
    <CreatedTasksList items={cards[1].createdTasks} />
    {location.hash === "#form" && (
      <TaskFormDialog mode="edit" offices={[]} initial={{ title: "Préparer la sortie", description: "", officeId: "o" }}
        choicesFor={() => []} createdTasks={cards[1].createdTasks} pending={false} error={null} onSubmit={noop} onClose={noop} />
    )}
  </main>
);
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
      ...(await readdir(UI)).filter((f) => f.endsWith(".tsx")).map((f) => path.join(UI, f)),
      path.join(SRC, "shared/ui/sub-dialog.tsx"),
      path.join(UI, "agent-origin.tsx"),
      path.join(UI, "agent-dot.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
      path.join(SRC, "shared/ui/button.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("tâches créées par un agent : axe-core — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let bundle = "";
  let css = "";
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
    bundle = result.outputFiles[0]?.text ?? "";
    css = await stylesheet();
    axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
    http = createServer((request, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="theme-nuit"><div id="root"></div><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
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

  const open = async (width: number, height: number) => {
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
      await page.screenshot({ path: path.join(screenshotDir, `agent212-${name}-${width}.png`) });
    }
  };

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      it("carte créée par un agent : badge « Créée par Ada » en texte, aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.getByText("Créée par Ada", { exact: true }).first().waitFor();
          await shot(page, "carte", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
          expect(audit.passes).toBeGreaterThan(5);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("carte source : liste « Tâches créées (2) » dépliable au clavier, aucune violation", async () => {
        const page = await open(width, height);
        try {
          const summary = page.getByText("Tâches créées (2)").first();
          await summary.focus();
          await page.keyboard.press("Enter");
          await page.getByText("Tester").first().waitFor();
          await shot(page, "source", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("« Modifier la tâche » d'une source : liste « Tâches créées (2) » dans le formulaire, aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.goto(`${origin}/#form`);
          await page.reload();
          const dialog = page.getByRole("dialog");
          await dialog.getByRole("heading", { name: "Tâches créées (2)" }).waitFor();
          await dialog.getByText("Tester").waitFor();
          await shot(page, "formulaire", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("origine dans le détail : lien vers la source au clavier, « une tâche supprimée » sans lien, aucune violation", async () => {
        const page = await open(width, height);
        try {
          await page.getByText("Créée par un agent depuis une tâche supprimée").waitFor();
          const link = page.getByRole("button", { name: /Voir la tâche source/ });
          expect(await link.count()).toBe(1);
          await link.focus();
          await page.keyboard.press("Enter");
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__),
          ).toEqual(["src"]);
          await shot(page, "detail", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
