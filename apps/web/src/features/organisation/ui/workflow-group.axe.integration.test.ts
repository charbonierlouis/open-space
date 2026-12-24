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
 * Confier une étape de workflow à un groupe (#418) : l'éditeur et le suivi dans un VRAI Chromium, en
 * 1280 et 360 px : choix au clavier, groupe supprimé, historique, pause, audit axe-core. Ignoré sans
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
import { WorkflowEditorDialog } from "@/features/organisation/ui/workflow-editor-dialog";
import { WorkflowRunDialog } from "@/features/organisation/ui/workflow-run-dialog";
import { agentChoices } from "@/features/organisation/ui/workflow-editor-view";
const S = window.__SCENARIO__;
const nothing = () => {};
const isAgent = (id) => S.agents.some((agent) => agent.id === id);
function App() {
  const [saved, setSaved] = useState("");
  return (
    <main><h1>Open Space</h1>
      <output id="saved">{saved}</output>
      {S.run ? (
        <WorkflowRunDialog title="Panier" run={S.run} agents={S.agents} groups={S.groups}
          pending={false} error={null} onRetry={nothing} onStop={nothing} onClose={nothing} />
      ) : (
        <WorkflowEditorDialog editing={S.workflow} initial={null} agents={agentChoices(S.agents, S.offices)}
          groups={S.groups} offices={S.offices} isAgent={isAgent} onClose={nothing}
          onSave={async (form) => { setSaved(JSON.stringify(form.steps.map((step) => [step.agentId, step.groupId ?? null]))); return { ok: true }; }} />
      )}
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
const steps = (reviewGroup: string) => [
  {
    id: "s1",
    type: "work",
    title: "Écrire",
    instructions: "Écris.",
    agentId: "lina",
    next: { kind: "step", stepId: "s2" },
  },
  {
    id: "s2",
    type: "check",
    title: "Tester",
    instructions: "Teste.",
    agentId: null,
    groupId: reviewGroup,
    onOk: { kind: "end" },
    onKo: { kind: "step", stepId: "s1" },
  },
];
const scenario = (reviewGroup = "g1", run: object | null = null) => ({
  offices: [office("dev", "Développement")],
  agents: [agent("lina", "Lina", "Développeuse", "dev"), agent("sam", "Sam", "Développeur", "dev")],
  groups: [group("g1", "dev", "Développeurs", ["lina", "sam"]), group("g2", "dev", "Testeurs", [])],
  workflow: {
    id: "wf",
    origin: "custom",
    name: "Développement testé",
    description: "",
    startStepId: "s1",
    maxLoops: 3,
    steps: steps(reviewGroup),
    createdByAgent: null,
    createdAt: 1,
    updatedAt: 1,
  },
  run: run && {
    id: "r",
    taskId: "t",
    workflowId: "wf",
    status: "running",
    stopReason: null,
    stopMessage: null,
    pauseMessage: null,
    currentStepId: "s2",
    awaitingDispatch: false,
    current: true,
    loops: 0,
    maxLoops: 3,
    steps: steps(reviewGroup),
    history: [],
    startedByAgent: null,
    createdAt: 1,
    updatedAt: 1,
    ...run,
  },
});
const record = (stepId: string, agentId: string, issue: string) => ({
  stepId,
  agentId,
  attemptId: stepId,
  startedAt: 36e6,
  finishedAt: issue === "running" ? null : 37e6,
  issue,
  result: issue === "running" ? null : "Fait.",
  resultTruncated: false,
  verdict: null,
  failure: null,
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

describe.skipIf(!available)("étape confiée à un groupe (#418) : Chromium réel", () => {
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
          await page.screenshot({ path: path.join(screenshotDir, `c418-${name}-${width}.png`) });
        }
      };

      it("éditeur : groupes et agents annoncés à part, choix au clavier, étape enregistrée", async () => {
        await withPage(scenario(), async (page) => {
          const holder = page.getByRole("combobox", { name: "Confiée à (étape 2)" });
          await holder.waitFor();
          expect(await holder.inputValue()).toBe("group:g1");
          const headings = await holder
            .locator("optgroup")
            .evaluateAll((items) => items.map((item) => (item as HTMLOptGroupElement).label));
          expect(headings).toEqual([
            "Groupes · l'agent est choisi quand l'étape démarre",
            "Agents",
          ]);
          expect(await violations(page)).toEqual([]);
          expect((await layout(page)).overflow).toBe(false);
          await holder.scrollIntoViewIfNeeded();
          await shot(page, "editeur");
          await holder.focus();
          await page.keyboard.press("ArrowDown");
          expect(await holder.inputValue()).toBe("group:g2");
          await page
            .getByRole("combobox", { name: "Confiée à (étape 1)" })
            .selectOption("group:g1");
          await page.getByRole("button", { name: "Enregistrer" }).click();
          await expect
            .poll(() => page.locator("#saved").textContent())
            .toBe('[[null,"g1"],[null,"g2"]]');
        });
      }, 60_000);

      it("groupe supprimé : étape à réparer, enregistrement bloqué avec la raison", async () => {
        await withPage(scenario("parti"), async (page) => {
          await page
            .getByText("Groupe supprimé : choisissez-en un autre", { exact: true })
            .waitFor();
          const holder = page.getByRole("combobox", { name: "Confiée à (étape 2)" });
          expect(await holder.getAttribute("aria-invalid")).toBe("true");
          expect(await page.getByRole("button", { name: "Enregistrer" }).isDisabled()).toBe(true);
          await page.getByText(/^Pour enregistrer : Étape 2 : Groupe supprimé/).waitFor();
          expect(await violations(page)).toEqual([]);
          await holder.scrollIntoViewIfNeeded();
          await shot(page, "a-reparer");
          await holder.selectOption("sam");
          await page.getByText(/^Le workflow est cohérent/).waitFor();
        });
      }, 60_000);

      it("suivi : l'agent et son groupe dans l'état et l'historique", async () => {
        const history = [record("s1", "lina", "ok"), record("s2", "sam", "running")];
        await withPage(scenario("g1", { history }), async (page) => {
          await page.getByText("Étape 2 sur 2 : Tester · Sam · Développeurs").waitFor();
          await page.getByText(/^Contrôle · Sam · Développeurs/).waitFor();
          expect(await violations(page)).toEqual([]);
          expect((await layout(page)).overflow).toBe(false);
          await shot(page, "suivi");
        });
      }, 60_000);

      it("pause sur groupe vide : le motif et « Relancer l'étape »", async () => {
        const pauseMessage =
          "Le groupe « Testeurs » est vide. Ajoutez un agent à ce groupe, puis relancez l'étape « Tester ».";
        const run = { status: "paused", pauseMessage, history: [record("s1", "lina", "ok")] };
        await withPage(scenario("g2", run), async (page) => {
          await page.getByText(/\(Groupe Testeurs\)\. Le groupe « Testeurs » est vide/).waitFor();
          await page.getByRole("button", { name: "Relancer l'étape" }).waitFor();
          expect(await violations(page)).toEqual([]);
          await shot(page, "pause");
        });
      }, 60_000);
    });
  }
});
