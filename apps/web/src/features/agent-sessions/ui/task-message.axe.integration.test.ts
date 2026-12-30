import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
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
 * « Écrire à… » (#421) dans un VRAI Chromium avec le vrai composant et le vrai CSS : axe-core
 * (WCAG A/AA) en 1280 et 320 px, envoi au clavier, fin de tâche pendant la saisie, assistant trop
 * ancien. Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const require = createRequire(import.meta.url);
const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TaskMessageComposer } from "@/features/agent-sessions/ui/task-message-composer";
const scenario = window.__SCENARIO__;
window.__SENT__ = [];
function App() {
  const [task, setTask] = useState({ taskId: "t1", title: "Tâche A", attemptId: "at1" });
  const [entries, setEntries] = useState([]);
  window.__FINISH__ = () => setTask(null);
  window.__NEXT__ = () => setTask({ taskId: "t2", title: "Tâche B", attemptId: "at2" });
  window.__DELIVER__ = () => setEntries((known) => known.map((e) => ({ ...e, delivery: "read" })));
  return (
    <main className="py-6">
      <h1 className="px-6 text-2xl font-bold">Camille</h1>
      <TaskMessageComposer
        name="Camille"
        availability={scenario.availability ?? "available"}
        task={task}
        entries={entries}
        onSend={(message) => {
          window.__SENT__.push(message.text);
          setEntries([{ id: 1, at: 0, kind: "user_message", messageId: message.messageId, delivery: "sending" }]);
          return true;
        }}
      />
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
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
  const files = [
    "features/agent-sessions/ui/task-message-composer.tsx",
    "shared/ui/button.ts",
    "shared/ui/focus-ring.ts",
  ];
  const sources = await Promise.all(files.map((file) => readFile(path.join(SRC, file), "utf8")));
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("« Écrire à… » : axe-core et clavier — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let scenario: { availability?: "outdated" | "offline" };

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
    http = createServer((_request, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="theme-nuit"><div id="root"></div><script>window.__SCENARIO__ = ${JSON.stringify(scenario)};</script><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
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
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  });

  const open = async (width: number, options: typeof scenario = {}): Promise<Page> => {
    scenario = options;
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.goto(origin);
    await page.getByRole("textbox", { name: "Écrire à Camille" }).waitFor();
    return page;
  };

  const violations = async (page: Page) => {
    await page.addScriptTag({
      content: await readFile(require.resolve("axe-core/axe.min.js"), "utf8"),
    });
    return page.evaluate(async (tags) => {
      const axe = (
        window as unknown as {
          axe: { run: (c: Document, o: unknown) => Promise<{ violations: unknown[] }> };
        }
      ).axe;
      const run = await axe.run(document, { runOnly: { type: "tag", values: tags } });
      return run.violations;
    }, RULE_TAGS);
  };

  for (const width of [1280, 320]) {
    describe(`${width} px`, () => {
      it("au clavier : Ctrl + Entrée envoie, le champ garde le focus et n'est vidé qu'à la réception", async () => {
        const page = await open(width);
        try {
          const field = page.getByRole("textbox", { name: "Écrire à Camille" });
          await page.keyboard.press("Tab");
          await page.keyboard.type("Utilise le bleu");
          await page.keyboard.press("Control+Enter");
          await page.getByRole("button", { name: "Envoi…" }).waitFor();
          expect(await field.inputValue()).toBe("Utilise le bleu");
          await page.evaluate(() => (window as never as { __DELIVER__: () => void }).__DELIVER__());
          await page.getByRole("status").filter({ hasText: "a reçu votre message" }).waitFor();
          expect(await field.inputValue()).toBe("");
          expect(await field.evaluate((node) => node === document.activeElement)).toBe(true);
          expect(await violations(page)).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("la tâche se termine pendant la saisie : texte conservé, raison écrite, sans débordement", async () => {
        const page = await open(width);
        try {
          const field = page.getByRole("textbox", { name: "Écrire à Camille" });
          await field.fill("Un texte à garder");
          await page.evaluate(() => (window as never as { __FINISH__: () => void }).__FINISH__());
          await page.getByRole("status").filter({ hasText: "La tâche est terminée" }).waitFor();
          expect(await field.inputValue()).toBe("Un texte à garder");
          await page.getByRole("button", { name: "Copier mon message" }).waitFor();
          expect(await violations(page)).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("la tâche suivante démarre : le brouillon ne peut pas partir vers elle", async () => {
        const page = await open(width);
        try {
          const field = page.getByRole("textbox", { name: "Écrire à Camille" });
          await field.fill("Pour la tâche A");
          await page.evaluate(() => (window as never as { __FINISH__: () => void }).__FINISH__());
          await page.evaluate(() => (window as never as { __NEXT__: () => void }).__NEXT__());
          await page.getByRole("status").filter({ hasText: "était pour « Tâche A »" }).waitFor();
          await field.press("Control+Enter");
          expect(
            await page.evaluate(() => (window as never as { __SENT__: string[] }).__SENT__),
          ).toEqual([]);
          await page.getByRole("button", { name: "Copier mon message" }).waitFor();
          expect(await violations(page)).toEqual([]);
          await field.fill("");
          await field.fill("Pour la tâche B");
          expect(await page.getByRole("button", { name: "Envoyer" }).isEnabled()).toBe(true);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("assistant trop ancien : champ désactivé avec explication", async () => {
        const page = await open(width, { availability: "outdated" });
        try {
          expect(await page.getByRole("textbox").isDisabled()).toBe(true);
          await page.getByRole("status").filter({ hasText: "trop ancien" }).waitFor();
          expect(await violations(page)).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
