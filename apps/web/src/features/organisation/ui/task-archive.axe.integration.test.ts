import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { compile } from "tailwindcss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Archivage des tâches terminées depuis plus de 24 h (#449) sur un tableau resté ouvert, dans un VRAI
 * Chromium à l'horloge simulée, en 1280 et 360 px : disparition sans rechargement, focus replacé sur
 * la carte voisine, colonne vide, audit axe-core. Ignoré sans navigateur
 * (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

const stubs: Plugin = { name: "aucun", setup() {} };

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = 24 * 60 * 60 * 1000;

const HARNESS = `
import { createRoot } from "react-dom/client";
import { ModalWindow } from "@/shared/ui/modal-window";
import { TaskBoard } from "@/features/organisation/ui/task-board";
const nothing = () => {};
const S = window.__SCENARIO__;
createRoot(document.getElementById("root")).render(
  <main><h1>Open Space</h1>
    <ModalWindow wide title="Tâches" onClose={nothing}>
      <TaskBoard status="ready" tasksStatus="ready" tasksTruncated={false} tasks={S.tasks}
        offices={S.offices} agentsByOffice={{}} groups={[]} groupsStatus="ready"
        live={{ activities: {}, permissions: [], disconnectedTaskIds: [], linked: true }}
        focusedOfficeId={null} actions={{}}
        ceo={{ requests: {}, autoAssign: false, request: nothing, dismiss: nothing, onOutcome: () => nothing, setAutoAssign: nothing }}
        workflows={{ runs: {}, load: nothing, loadCatalogue: nothing }}
        routines={{ count: 0, byId: {}, timeZone: "Europe/Paris", create: nothing, open: nothing }}
        onOpenShop={nothing} onAnswerQuestion={nothing} onReload={nothing} />
    </ModalWindow>
  </main>
);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const office = (id: string, name: string, kind = "standard") => ({
  id,
  kind,
  name,
  workingDirectory: "app",
  seats: 4,
  ambiance: "light_wood",
  slot: { x: 0, y: 0 },
  toolAccess: { mode: "inherit" },
  guidelines: [],
  createdAt: 1,
  updatedAt: 1,
});
const task = (id: string, title: string, override: object) => ({
  id,
  title,
  description: "",
  officeId: "dev",
  status: "todo",
  agentId: null,
  groupId: null,
  failure: null,
  feedback: null,
  result: null,
  resultTruncated: false,
  usage: null,
  ceoDecision: null,
  routine: null,
  createdBy: null,
  pendingQuestion: null,
  exchanges: [],
  createdAt: 1,
  updatedAt: 1,
  ...override,
});
/** Terminée, à `seconds` secondes de son archivage. */
const done = (id: string, title: string, seconds: number) =>
  task(id, title, { status: "done", completedAt: NOW - DAY + seconds * 1000 });
const scenario = {
  offices: [office("dev", "Développement")],
  tasks: [
    done("first", "Ranger le code", 40),
    done("second", "Écrire la notice", 3_600),
    task("review", "Relire la maquette", { status: "review" }),
  ],
};

async function stylesheet(): Promise<string> {
  const root = path.dirname(require.resolve("tailwindcss/package.json"));
  const compiler = await compile(await readFile(path.join(SRC, "app/globals.css"), "utf8"), {
    base: root,
    loadStylesheet: async (id, base) => {
      const file = id === "tailwindcss" ? path.join(root, "index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  const folders = [UI, path.join(SRC, "shared/ui")];
  const files = await Promise.all(
    folders.map(async (folder) =>
      (await readdir(folder))
        .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
        .map((file) => path.join(folder, file)),
    ),
  );
  const sources = await Promise.all(files.flat().map((file) => readFile(file, "utf8")));
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("archivage sur un tableau ouvert (#449) : Chromium réel", () => {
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
      plugins: [stubs],
      alias: { "@": SRC },
      define: { "process.env.NODE_ENV": '"production"' },
    });
    bundle = result.outputFiles[0]?.text ?? "";
    css = await stylesheet();
    axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
    http = createServer((_request, response) => {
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
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  });

  const violations = async (page: Page) => {
    // Contraste mesuré animations terminées.
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) settle(animation);
      // Une pastille qui pulse sans fin ne peut pas être terminée : on l'arrête.
      function settle(animation: Animation) {
        const endless = animation.effect?.getComputedTiming().endTime === Infinity;
        if (endless) animation.cancel();
        else animation.finish();
      }
    });
    await page.addScriptTag({ content: axeSource });
    return page.evaluate(async (tags) => {
      const { axe } = window as unknown as {
        axe: {
          run: (
            c: Document,
            o: unknown,
          ) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
        };
      };
      const run = await axe.run(document, { runOnly: { type: "tag", values: tags } });
      return run.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }));
    }, RULE_TAGS);
  };

  /** Contrôles visibles de la fenêtre de moins de 44 px de haut, et débordement horizontal. */
  const layout = (page: Page) =>
    page.evaluate(() => {
      const box = [...document.querySelectorAll("dialog[open]")].at(-1) as HTMLElement;
      const small = [
        ...box.querySelectorAll<HTMLElement>(
          "button, input:not([type=radio]):not([type=checkbox])",
        ),
      ]
        .filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 43.5)
        .map((el) => el.textContent);
      return { small, overflow: box.scrollWidth > box.clientWidth };
    });

  for (const width of [1280, 360]) {
    it(`${width} px : la carte disparaît, le focus passe à la voisine, puis la colonne se vide`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      page.setDefaultTimeout(5_000);
      try {
        await page.clock.install({ time: NOW });
        await page.goto(origin);
        if (width < 820) await page.getByRole("tab", { name: /^Terminé/ }).click();
        const first = page.getByRole("article", { name: "Ranger le code" });
        const second = page.getByRole("article", { name: "Écrire la notice" });
        await first.getByRole("button", { name: /Plus d'actions/ }).focus();

        await page.clock.runFor("01:00");
        await first.waitFor({ state: "detached" });
        await expect.poll(() => second.evaluate((el) => el === document.activeElement)).toBe(true);

        await page.clock.runFor("01:00:00");
        await second.waitFor({ state: "detached" });
        await page.getByText("Rien de terminé pour le moment.").waitFor();
        const create = page.getByRole("button", { name: "+ Nouvelle tâche" });
        await expect.poll(() => create.evaluate((el) => el === document.activeElement)).toBe(true);

        await page.clock.resume();
        expect(await violations(page)).toEqual([]);
        expect(await layout(page)).toEqual({ small: [], overflow: false });
      } finally {
        await page.close();
      }
    }, 30_000);
  }
});
