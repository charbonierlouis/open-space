import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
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
 * Confier une tâche à un groupe (#416) : le vrai tableau des tâches dans un VRAI Chromium, en 1280 et
 * 360 px : choix au clavier, groupe vide refusé avec sa raison, cartes, audit axe-core. Ignoré sans
 * navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

const stubs: Plugin = { name: "aucun", setup() {} };

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ModalWindow } from "@/shared/ui/modal-window";
import { TaskBoard } from "@/features/organisation/ui/task-board";
const nothing = () => {};
const S = window.__SCENARIO__;
window.__CALLS__ = [];
const ok = (value) => Promise.resolve({ ok: true, value });
function App() {
  const [tasks, setTasks] = useState(S.tasks);
  const change = (id, patch) => {
    const next = { ...tasks.find((task) => task.id === id), ...patch };
    setTasks(tasks.map((task) => (task.id === id ? next : task)));
    return ok(next);
  };
  const actions = {
    createTask: (request) => {
      window.__CALLS__.push(["create", request]);
      const task = { ...S.tasks[0], id: "new", agentId: null, groupId: null, ...request, status: request.agentId || request.groupId ? "todo" : "backlog" };
      setTasks([...tasks, task]);
      return ok(task);
    },
    assignTask: (id, agentId) => { window.__CALLS__.push(["agent", id, agentId]); return change(id, { agentId, groupId: null, status: "todo" }); },
    assignTaskToGroup: (id, groupId) => { window.__CALLS__.push(["group", id, groupId]); return change(id, { agentId: null, groupId, status: "todo" }); },
    unassignTask: (id) => change(id, { agentId: null, groupId: null, status: "backlog" }),
    updateTask: nothing, changeTaskStatus: nothing, deleteTask: nothing,
  };
  return (
    <main><h1>Open Space</h1>
      <ModalWindow wide title="Tâches" onClose={nothing}>
        <TaskBoard status="ready" tasksStatus="ready" tasksTruncated={false} tasks={tasks}
          offices={S.offices} agentsByOffice={S.agentsByOffice} groups={S.groups} groupsStatus={S.groupsStatus ?? "ready"}
          live={{ activities: {}, permissions: [], disconnectedTaskIds: [], linked: true }}
          focusedOfficeId={null} actions={actions}
          ceo={{ requests: {}, autoAssign: false, request: nothing, dismiss: nothing, onOutcome: () => nothing, setAutoAssign: nothing }}
          workflows={{ runs: {}, load: nothing, loadCatalogue: nothing }}
          routines={{ count: 0, byId: {}, timeZone: "Europe/Paris", create: nothing, open: nothing }}
          onOpenShop={nothing} onAnswerQuestion={nothing} onReload={nothing} />
      </ModalWindow>
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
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
const agent = (id: string, name: string, role: string, officeId: string) => ({
  id,
  kind: "hired",
  profileId: null,
  name,
  role,
  officeId,
  systemPrompt: "",
  allowedTools: ["Read"],
  toolApproval: "auto_read_only",
  model: "",
  appearance: { color: "#6ee7b7" },
  toolAccess: { mode: "inherit" },
  createdAt: 1,
  updatedAt: 1,
});
const group = (id: string, officeId: string, name: string, memberIds: string[]) => ({
  id,
  officeId,
  name,
  memberIds,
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
const scenario = (override: object = {}) => ({
  offices: [office("dev", "Développement"), office("mkt", "Marketing")],
  agentsByOffice: {
    dev: [
      agent("lina", "Lina", "Développeuse", "dev"),
      agent("sam", "Sam", "Développeur", "dev"),
      agent("noe", "Noé", "Testeur", "dev"),
    ],
    mkt: [],
  },
  groups: [
    group("g1", "dev", "Développeurs", ["lina", "sam"]),
    group("g2", "dev", "Testeurs", ["noe"]),
    group("g3", "dev", "Rédaction", []),
  ],
  tasks: [
    task("idea", "Page « Tarifs »", { status: "backlog" }),
    task("wait", "Tester le panier", { groupId: "g2", createdAt: 2 }),
    task("empty", "Écrire la newsletter", { groupId: "g3", createdAt: 3 }),
    task("run", "Corriger le menu", { status: "in_progress", agentId: "sam", groupId: "g1" }),
    task("run2", "Relire", { status: "in_progress", agentId: "noe" }),
  ],
  ...override,
});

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

describe.skipIf(!available)("tâche confiée à un groupe (#416) : Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let bundle = "";
  let css = "";
  let axeSource = "";
  let data = scenario();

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
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="theme-nuit"><div id="root"></div><script>window.__SCENARIO__ = ${JSON.stringify(data).replaceAll("<", "\\u003c")};</script><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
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

  const focused = (page: Page) =>
    page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return active?.getAttribute("aria-label") ?? active?.textContent ?? "";
    });

  const expectFocus = (page: Page, name: string) => expect.poll(() => focused(page)).toBe(name);

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 360, height: 740 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      const withPage = async (
        next: ReturnType<typeof scenario>,
        run: (page: Page) => Promise<void>,
        query = "",
      ) => {
        data = next;
        const page = await browser.newPage({ viewport: { width, height } });
        page.setDefaultTimeout(5_000);
        try {
          await page.goto(`${origin}/${query}`);
          await run(page);
        } finally {
          await page.close();
        }
      };

      const shot = async (page: Page, name: string) => {
        if (screenshotDir) {
          await page.screenshot({ path: path.join(screenshotDir, `c416-${name}-${width}.png`) });
        }
      };

      const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
      const column = async (page: Page, name: RegExp) => {
        if (width < 820) await page.getByRole("tab", { name }).click();
      };
      const calls = (page: Page) =>
        page.evaluate(() => (window as unknown as { __CALLS__: unknown[] }).__CALLS__);

      it("« Confier à… » : groupes et agents séparés, choix au clavier, groupe vide refusé", async () => {
        await withPage(scenario(), async (page) => {
          await column(page, /^Boîte à idées/);
          await button(page, "Confier à… (« Page « Tarifs » »)").click();
          const groups = page.getByRole("group", {
            name: "Groupes · le premier agent libre la prend",
          });
          await groups.waitFor();
          await page.getByRole("group", { name: "Agents du bureau" }).waitFor();
          const devs = groups.getByRole("button", {
            name: /Développeurs.*2 membres, dont 1 libre/,
          });
          await expect.poll(() => devs.evaluate((el) => el === document.activeElement)).toBe(true);
          await groups.getByText("1 membre, pas libre · elle attendra").waitFor();
          const empty = groups.getByRole("button", {
            name: /Rédaction.*Aucun membre : ajoutez un agent/,
          });
          expect(await empty.getAttribute("aria-disabled")).toBe("true");
          await page.keyboard.press("End");
          await page.keyboard.press("Enter");
          expect(await calls(page)).toEqual([]);
          expect(await violations(page)).toEqual([]);
          await shot(page, "confier");
          await page.keyboard.press("Home");
          await page.keyboard.press("Enter");
          await page
            .getByText(/est confiée au groupe « Développeurs » : le premier agent libre la prend/)
            .waitFor();
          expect(await calls(page)).toEqual([["group", "idea", "g1"]]);
        });
      }, 60_000);

      it("cartes : groupe et motif d'attente, puis agent et groupe", async () => {
        await withPage(scenario(), async (page) => {
          await column(page, /^À faire/);
          const card = (title: string) => page.getByRole("article", { name: title });
          await card("Tester le panier").getByText("Groupe Testeurs").waitFor();
          await card("Tester le panier").getByText("En attente d'un agent du groupe").waitFor();
          await card("Écrire la newsletter")
            .getByText("Groupe vide : ajoutez un agent ou choisissez un autre destinataire.")
            .waitFor();
          expect(await violations(page)).toEqual([]);
          expect((await layout(page)).overflow).toBe(false);
          await shot(page, "cartes");
          await button(page, "Confier à… (« Écrire la newsletter »)").click();
          await page.getByRole("button", { name: /^Lina/ }).click();
          expect(await calls(page)).toEqual([["agent", "empty", "lina"]]);
          await column(page, /^En cours/);
          await card("Corriger le menu").getByText("Sam · Développeurs").waitFor();
        });
      }, 60_000);

      it("« Nouvelle tâche » : confiée à un groupe dès sa création ; jamais pour une routine", async () => {
        await withPage(scenario(), async (page) => {
          await button(page, "+ Nouvelle tâche").click();
          await page.getByLabel("Titre").fill("Accueil");
          await button(page, "Confier à…").click();
          await page.getByRole("button", { name: /^Développeurs/ }).waitFor();
          expect(await violations(page)).toEqual([]);
          expect(await layout(page)).toEqual({ small: [], overflow: false });
          await expectFocus(page, "Développeurs 2 membres, dont 1 libre");
          await shot(page, "nouvelle");
          await button(page, "← Retour à la tâche").click();
          await page.getByText("À une date", { exact: true }).click();
          await button(page, "Confier à…").click();
          await page
            .getByText("Une tâche programmée se confie à un agent, pas à un groupe.")
            .waitFor();
          expect(await page.getByRole("button", { name: /^Développeurs/ }).count()).toBe(0);
          await button(page, "← Retour à la tâche").click();
          await page.getByText("Dès que possible", { exact: true }).click();
          await button(page, "Confier à…").click();
          await page.getByRole("button", { name: /^Développeurs/ }).click();
          await page.getByText(/« Accueil » est confiée au groupe/).waitFor();
          expect(await calls(page)).toMatchObject([
            ["create", { title: "Accueil", groupId: "g1" }],
          ]);
        });
      }, 60_000);

      it("groupes illisibles : dit, et les agents restent proposés", async () => {
        await withPage(scenario({ groups: [], groupsStatus: "unavailable" }), async (page) => {
          await column(page, /^Boîte à idées/);
          await button(page, "Confier à… (« Page « Tarifs » »)").click();
          await page.getByText("Groupes indisponibles : vérifiez votre connexion.").waitFor();
          await page.getByRole("button", { name: /^Lina/ }).waitFor();
          expect(await violations(page)).toEqual([]);
        });
      }, 60_000);
    });
  }
});
