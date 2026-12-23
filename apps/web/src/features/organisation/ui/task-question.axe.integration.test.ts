import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { compile } from "tailwindcss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Question d'un agent (#328, #260, #262) dans un VRAI Chromium, avec le vrai CSS et les vrais
 * composants, en 1280 et 390 px : axe-core sans violation, réponse au clavier, erreurs annoncées,
 * liste des questions. Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE) ; avec
 * OPEN_SPACE_SCREENSHOT_DIR, une capture par écran.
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
import { QuestionThreadCard } from "@/features/organisation/ui/question-thread-card";
import { PendingQuestions } from "@/features/organisation/ui/pending-questions";
const scenario = new URLSearchParams(location.search).get("s");
window.__CALLS__ = [];
const pending = { text: "Quelle couleur principale voulez-vous pour la page d'accueil ?", askedAt: 0, attemptId: "x1" };
const items = [
  { taskId: "t1", taskTitle: "Accueil", agentId: "a1", agentName: "Maël", question: pending.text, askedAt: 0 },
  { taskId: "t2", taskTitle: "Ventes", agentId: "a2", agentName: "Tom", question: "Faut-il inclure les ventes 2025 ?", askedAt: 0 },
];
const states = {
  list: { status: "ready", questions: items }, empty: { status: "ready", questions: [] },
  loading: { status: "loading" }, failed: { status: "unavailable" },
};
function Thread() {
  const [thread, setThread] = useState({ taskId: "t1", taskTitle: "Page d'accueil", pending, exchanges: [] });
  const onAnswer = async (taskId, request) => {
    window.__CALLS__.push([taskId, request]);
    if (scenario === "down") return { ok: false, error: { kind: "unavailable" } };
    const answered = { ...thread, pending: null, exchanges: scenario === "taken" ? [{ question: pending.text, answer: "Vert", askedAt: 0, answeredAt: 1 }] : [{ question: pending.text, answer: request.answer, askedAt: 0, answeredAt: 1 }] };
    setThread(answered);
    return scenario === "taken"
      ? { ok: false, error: { kind: "rejected", code: "question_not_pending", message: "x" } }
      : { ok: true, value: {} };
  };
  return <QuestionThreadCard agentName="Maël" thread={thread} onAnswer={onAnswer} />;
}
function List() {
  const [open, setOpen] = useState(false);
  return <PendingQuestions state={states[scenario]} open={open} onToggle={() => setOpen(!open)}
    onSelect={(item) => window.__CALLS__.push(item.agentId)} onRetry={() => window.__CALLS__.push("retry")} />;
}
createRoot(document.getElementById("root")).render(
  <main className="p-6"><h1 className="text-2xl font-bold">Mon équipe</h1><h2 className="text-xl font-bold">Maël</h2>
    {scenario in states ? <List /> : <Thread />}</main>,
);
`;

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
      path.join(UI, "question-thread-card.tsx"),
      path.join(UI, "pending-questions.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
      path.join(SRC, "shared/ui/button.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("question d'un agent : axe-core et clavier, Chromium réel", () => {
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

  const calls = (page: Page) =>
    page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__);

  const audit = async (page: Page, name: string) => {
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, `question258-${name}.png`) });
    }
    await page.addScriptTag({ content: axeSource });
    const violations = await page.evaluate(async () => {
      const { axe } = window as unknown as {
        axe: {
          run: (
            c: Document,
            o: unknown,
          ) => Promise<{ violations: { id: string; nodes: { failureSummary: string }[] }[] }>;
        };
      };
      const run = await axe.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
        },
      });
      return run.violations.map((v) => [v.id, v.nodes.map((n) => n.failureSummary)]);
    });
    expect(violations).toEqual([]);
  };

  for (const width of [1280, 390]) {
    describe(`${width} px`, () => {
      const open = async (scenario: string) => {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        await page.goto(`${origin}/?s=${scenario}`);
        return page;
      };

      it("répond au clavier (Ctrl+Entrée) : réponse affichée, confirmation annoncée", async () => {
        const page = await open("ok");
        await page.getByText("Maël attend votre réponse").waitFor();
        await audit(page, `attente-${width}`);
        const field = page.getByRole("textbox", { name: "Votre réponse" });
        await field.fill("Indigo, comme le logo");
        await field.press("Control+Enter");
        const status = page.getByRole("status");
        await status.getByText("Réponse envoyée. Maël reprend sa tâche.").waitFor();
        expect(await page.getByText("Indigo, comme le logo").count()).toBe(1);
        expect(await field.count()).toBe(0);
        expect(await calls(page)).toEqual([
          ["t1", { attemptId: "x1", answer: "Indigo, comme le logo" }],
        ]);
        await audit(page, `repondue-${width}`);
        await page.close();
      }, 60_000);

      it("réponse vide : bloquée, message relié au champ, focus rendu", async () => {
        const page = await open("ok");
        await page.getByRole("button", { name: "Envoyer la réponse" }).click();
        await page
          .getByRole("alert")
          .getByText(/Écrivez une réponse/)
          .waitFor();
        const field = page.getByRole("textbox", { name: "Votre réponse" });
        expect(await field.getAttribute("aria-invalid")).toBe("true");
        expect(await field.evaluate((element) => element === document.activeElement)).toBe(true);
        expect(await calls(page)).toEqual([]);
        await audit(page, `vide-${width}`);
        await page.close();
      }, 60_000);

      it("panne : la réponse reste dans le champ ; déjà répondue : information", async () => {
        const down = await open("down");
        const field = down.getByRole("textbox", { name: "Votre réponse" });
        await field.fill("Indigo");
        await down.getByRole("button", { name: "Envoyer la réponse" }).click();
        await down
          .getByRole("alert")
          .getByText(/conservée dans le champ/)
          .waitFor();
        expect(await field.inputValue()).toBe("Indigo");
        await audit(down, `panne-${width}`);
        await down.close();
        const taken = await open("taken");
        await taken.getByRole("textbox", { name: "Votre réponse" }).fill("Indigo");
        await taken.getByRole("button", { name: "Envoyer la réponse" }).click();
        await taken
          .getByRole("status")
          .getByText(/Rien n'a été renvoyé/)
          .waitFor();
        await audit(taken, `deja-${width}`);
        await taken.close();
      }, 60_000);

      it("liste : compteur annoncé, ouverture et choix au clavier", async () => {
        const page = await open("list");
        const toggle = page.getByRole("button", { name: "Questions 2 en attente" });
        await toggle.focus();
        await page.keyboard.press("Enter");
        expect(await toggle.getAttribute("aria-expanded")).toBe("true");
        await audit(page, `liste-${width}`);
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        expect(await calls(page)).toEqual(["a1"]);
        await page.close();
      }, 60_000);

      it("liste : l'ancienneté avance seule, chaque minute", async () => {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        await page.clock.install({ time: 300_000 });
        await page.goto(`${origin}/?s=list`);
        await page.getByRole("button", { name: "Questions 2 en attente" }).click();
        await page.getByText("il y a 5 min").first().waitFor({ timeout: 5_000 });
        await page.clock.runFor(60_000);
        await page.getByText("il y a 6 min").first().waitFor({ timeout: 5_000 });
        await page.close();
      }, 60_000);

      it("liste vide, chargement, panne", async () => {
        const empty = await open("empty");
        await empty.getByRole("button", { name: "Questions : aucune en attente" }).click();
        await empty.getByText("sa question apparaîtra ici").waitFor();
        await audit(empty, `liste-vide-${width}`);
        await empty.close();
        const loading = await open("loading");
        await loading.getByRole("button", { name: "Questions" }).click();
        await loading.getByText("Chargement des questions…").waitFor();
        await loading.close();
        const failed = await open("failed");
        await failed.getByRole("button", { name: "Questions" }).click();
        await failed.getByRole("button", { name: "Réessayer" }).click();
        expect(await calls(failed)).toEqual(["retry"]);
        await audit(failed, `liste-panne-${width}`);
        await failed.close();
      }, 60_000);
    });
  }
});
