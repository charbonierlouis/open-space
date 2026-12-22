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
 * Audit d'accessibilité (axe-core) et parcours clavier de l'éditeur et de l'historique d'une routine
 * workflow (#234, #235), dans un VRAI Chromium, avec le vrai CSS Tailwind et les vrais composants, en
 * 1280 et 390 px de large : choix tâche / workflow aux flèches, aperçu des étapes, workflow à réparer,
 * état vide, détail d'une exécution et retour du focus. Ignoré sans navigateur (variable
 * OPEN_SPACE_BROWSER_EXECUTABLE) ; avec OPEN_SPACE_SCREENSHOT_DIR, une capture par écran audité.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RoutineEditorDialog } from "@/features/organisation/ui/routine-editor-dialog";
import { RoutineHistoryDialog } from "@/features/organisation/ui/routine-history-dialog";
import { checkRoutineForm } from "@/features/organisation/ui/routine-form-view";
import { workflowOptions } from "@/features/organisation/ui/routine-workflow-options";
const screen = new URLSearchParams(location.search).get("screen");
const people = [
  { id: "a1", name: "Rose", role: "Dév", kind: "agent", officeId: "o1" },
  { id: "a2", name: "Basile", role: "Revue", kind: "agent", officeId: "o1" },
];
const step = (id, title, agentId) => ({ id, type: "work", title, instructions: "", agentId, next: { kind: "end" } });
const flow = (id, name, second) => ({ id, name, origin: "custom", description: "", steps: [step("s1", "Cadrage", "a1"), step("s2", "Revue", second)] });
const flows = screen === "empty" ? [] : [flow("ok", "Livraison", "a2"), flow("ko", "Cassé", null)];
const options = workflowOptions([...flows, { ...flow("def", "Modèle", null), origin: "builtin" }], people);
const existing = screen !== "repair" ? null : {
  id: "r", title: "Revue quotidienne", description: "Relire.", officeId: "o1", assignee: { kind: "workflow", workflowId: "ko" },
  schedule: { kind: "daily", time: { hour: 9, minute: 0 } }, timeZone: "Europe/Paris", startsAt: 1, endsAt: null,
  missedPolicy: "run_once", status: "active", nextDueAt: null, createdAt: 1, updatedAt: 1,
};
const contextFor = (current) => ({ now: Date.now(), agents: people, ceoOfficeId: "ceo", workflows: options, existing: current });
const noop = () => {};
const run = {
  id: "run", taskId: "t1", workflowId: "ok", status: "paused", stopReason: null, stopMessage: null, pauseMessage: "Le test a échoué.",
  currentStepId: "s2", awaitingDispatch: false, current: true, loops: 0, maxLoops: 3, startedByAgent: null, createdAt: 1, updatedAt: 1,
  steps: flows[0]?.steps ?? [],
  history: [
    { stepId: "s1", agentId: "a1", attemptId: "x1", startedAt: 1, finishedAt: 2, issue: "ok", result: "Plan validé", resultTruncated: false, verdict: null, failure: null },
    { stepId: "s2", agentId: "a2", attemptId: "x2", startedAt: 3, finishedAt: 4, issue: "failed", result: null, resultTruncated: false, verdict: null, failure: "Le test a échoué." },
  ],
};
const runs = [
  { kind: "task", dueAt: 3e9, task: { id: "t1", title: "Revue", status: "in_progress", failure: null, routine: { routineId: "r", dueAt: 3e9, manual: false } }, workflowProgress: { stepIndex: 2, stepCount: 2, stepTitle: "Revue", status: "paused" } },
  { kind: "skipped", dueAt: 2e9, reason: "previous_paused", missedCount: 1 },
  { kind: "task", dueAt: 1e9, task: { id: "t0", title: "Revue", status: "done", failure: null, routine: { routineId: "r", dueAt: 1e9, manual: false } }, workflowProgress: { stepIndex: 2, stepCount: 2, stepTitle: "Revue", status: "done" } },
];
const history = async () => ({ ok: true, value: runs });
const runOf = async () => ({ ok: true, value: run });
function App() {
  const [opened, setOpened] = useState("");
  return (
    <main>
      <h1>Routines</h1>
      <p id="opened">{opened}</p>
      {screen === "history" ? (
        <RoutineHistoryDialog routine={{ id: "r", title: "Revue quotidienne", timeZone: "Europe/Paris" }} upcoming={null} agents={people}
          history={history} runOf={runOf} onAct={async () => ({ ok: true, value: undefined })} onOpenTask={setOpened} onClose={noop} />
      ) : (
        <RoutineEditorDialog editing={existing} agents={people} catalogue={{ status: "ready", options }} offices={[{ id: "o1", name: "Studio", kind: "standard" }]}
          timeZone="Europe/Paris" defaultOfficeId="o1" contextFor={contextFor}
          onSave={async (values, current) => {
            const checked = checkRoutineForm(values, contextFor(current));
            return checked.ok ? { ok: true, value: null } : { ok: false, error: { fields: checked.error, summary: "Refus" } };
          }}
          onRunNow={noop} onDelete={noop} onRetryCatalogue={noop} onOpenWorkflows={() => setOpened("workflows")} onClose={() => setOpened("closed")} />
      )}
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
      ...(await readdir(UI)).filter((f) => f.endsWith(".tsx")).map((f) => path.join(UI, f)),
      path.join(SRC, "shared/ui/sub-dialog.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
      path.join(SRC, "shared/ui/surface.ts"),
      path.join(SRC, "shared/ui/button.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("routine workflow : axe-core — Chromium réel", () => {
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

  const open = async (screen: string, width: number, height: number) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`${origin}/?screen=${screen}`);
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
      await page.screenshot({ path: path.join(screenshotDir, `routine-${name}-${width}.png`) });
    }
  };

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      const audited = async (screen: string, visit: (page: Page) => Promise<void>) => {
        const page = await open(screen, width, height);
        try {
          await visit(page);
          await shot(page, screen, width);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      };

      it("éditeur : les flèches changent de mode, l'aperçu montre les étapes, le titre reste", async () => {
        await audited("editor", async (page) => {
          await page.getByLabel("Titre", { exact: true }).fill("Revue quotidienne");
          await page.getByRole("radio", { name: "Confier une tâche" }).focus();
          await page.keyboard.press("ArrowDown");
          expect(await page.getByRole("radio", { name: "Lancer un workflow" }).isChecked()).toBe(
            true,
          );
          expect(await page.getByLabel("Titre", { exact: true }).inputValue()).toBe(
            "Revue quotidienne",
          );
          await page.getByLabel("Consigne donnée à chaque étape").waitFor();
          const list = page.getByLabel("Workflow", { exact: true });
          expect(await list.locator("option:disabled").allTextContents()).toEqual([
            "Cassé (à réparer)",
            "Modèle (par défaut, à dupliquer)",
          ]);
          await list.selectOption("ok");
          const steps = page.getByRole("list", { name: "Étapes du workflow « Livraison » (2)" });
          expect(await steps.getByRole("listitem").allTextContents()).toEqual([
            "1.CadrageRose",
            "2.RevueBasile",
          ]);
        });
      }, 60_000);

      it("workflow à réparer : le choix est restauré, l'enregistrement refusé et le focus sur le champ", async () => {
        await audited("repair", async (page) => {
          await page.getByText("L'étape 2 « Revue » n'a plus d'agent.").waitFor();
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await page.getByText("Enregistrement impossible : réparez d'abord l'étape 2.").waitFor();
          expect(await page.evaluate(() => document.activeElement?.id)).toContain("-workflow");
          expect(await page.locator("#opened").textContent()).toBe("");
        });
      }, 60_000);

      it("sans workflow : l'état vide mène à la création", async () => {
        await audited("empty", async (page) => {
          await page.getByText("Lancer un workflow", { exact: true }).click();
          await page.getByText("Aucun workflow pour le moment").waitFor();
          await page.getByRole("button", { name: "Créer un workflow" }).click();
          expect(await page.locator("#opened").textContent()).toBe("workflows");
        });
      }, 60_000);

      it("historique : la ligne ouvre le détail, le retour rend le focus, la tâche reste accessible", async () => {
        await audited("history", async (page) => {
          const row = page.getByRole("button", { name: /^Détail des étapes/ }).first();
          await row.click();
          await page.getByText("Le test a échoué.").first().waitFor();
          await shot(page, "detail", width);
          expect((await violations(page)).violations).toEqual([]);
          // L'audit fige les animations à mi-parcours (la feuille mobile reste hors de l'écran).
          await page.evaluate(() => document.getAnimations().forEach((item) => item.finish()));
          await page.getByRole("button", { name: "← Retour à l'historique" }).click();
          expect(
            await page.evaluate(() => document.activeElement?.getAttribute("data-history-row")),
          ).toBe("task:t1");
          await page
            .getByRole("button", { name: /^Voir la tâche/ })
            .first()
            .click();
          expect(await page.locator("#opened").textContent()).toBe("t1");
        });
      }, 60_000);
    });
  }
});
