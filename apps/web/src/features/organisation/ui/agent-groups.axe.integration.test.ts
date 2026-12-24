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
 * Groupes d'agents (#414) : onglet « Groupes » de « Mon équipe » dans un VRAI Chromium, avec les vrais
 * composants et le vrai CSS, en 1280 et 360 px : clavier, focus et audit axe-core. La session est
 * doublée ; les règles des groupes restent celles du domaine. Ignoré sans navigateur
 * (OPEN_SPACE_BROWSER_EXECUTABLE) ; avec OPEN_SPACE_SCREENSHOT_DIR, une capture par écran.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

/** Double de la session : état en mémoire, règles du domaine, pannes et lenteurs commandées. */
const PROVIDER = `
import { useSyncExternalStore } from "react";
import * as domain from "@/features/organisation/domain/agent-group";
let state = { status: "ready", groupsStatus: "ready", tasksStatus: "ready", ...window.__SCENARIO__ };
let seq = 0;
const listeners = new Set();
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const set = (next) => { state = next; for (const listener of [...listeners]) listener(); };
window.__CALLS__ = 0;
window.__SET__ = (patch) => set({ ...state, ...patch });
const context = (officeId) => ({
  office: state.offices.find((o) => o.id === officeId),
  siblings: state.groups.filter((g) => g.officeId === officeId),
  agents: Object.values(state.agentsByOffice).flat(),
});
async function write(change, apply) {
  window.__CALLS__ += 1;
  if (window.__HOLD__) await new Promise((resolve) => { window.__RELEASE__ = resolve; });
  if (window.__FAIL__) return { ok: false, error: window.__FAIL__ };
  const changed = change();
  if (!changed.ok) return { ok: false, error: { kind: "rejected", ...changed.error } };
  set({ ...state, groups: apply(changed.value) });
  return changed;
}
const actions = {
  reload() { window.__RELOADED__ = true; },
  createAgentGroup: (officeId, draft) =>
    write(() => domain.createAgentGroup({ id: "n" + ++seq, now: 1 }, draft, context(officeId)), (g) => [...state.groups, g]),
  updateAgentGroup: (id, changes) => {
    const group = state.groups.find((g) => g.id === id);
    return write(() => domain.reviseAgentGroup(group, changes, context(group.officeId), 1), (g) => state.groups.map((o) => (o.id === id ? g : o)));
  },
  deleteAgentGroup: (id) =>
    write(() => domain.ensureGroupDeletable(state.tasks.filter((t) => t.groupId === id)), () => state.groups.filter((g) => g.id !== id)),
};
export function useOrganisation() {
  const current = useSyncExternalStore(subscribe, () => state);
  return { ...current, ...actions };
}
`;

const stubs: Plugin = {
  name: "doubles",
  setup(bundle) {
    bundle.onResolve({ filter: /^\.\/(organisation-provider|use-routines)$/ }, (args) => ({
      path: args.path,
      namespace: "double",
    }));
    bundle.onLoad({ filter: /.*/, namespace: "double" }, (args) => ({
      contents: args.path.includes("routines")
        ? 'export const useRoutines = () => ({ state: { status: "ready", routines: [] }, retry() {} });'
        : PROVIDER,
      loader: "js",
      resolveDir: WEB_ROOT,
    }));
  },
};

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ModalWindow } from "@/shared/ui/modal-window";
import { TeamPanel } from "@/features/organisation/ui/team-panel";
const nothing = () => {};
function App() {
  const [opened, setOpened] = useState("");
  return (
    <main><h1>Open Space</h1><p id="opened">{opened}</p>
      <ModalWindow wide title="Mon équipe" subtitle="Vos agents, par bureau." onClose={nothing}>
        <div className="-mx-6 max-sm:-mx-5"><div className="mx-auto w-full max-w-3xl">
          <TeamPanel onHire={nothing} onViewPost={nothing} onPendingChange={nothing} closeAttempt={0}
            onOpenTask={setOpened} />
        </div></div>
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
const scenario = (groups?: ReturnType<typeof group>[]) => ({
  offices: [
    office("dev", "Développement"),
    office("mkt", "Marketing"),
    office("ceo", "Bureau du CEO", "ceo"),
  ],
  agentsByOffice: {
    dev: [
      agent("lina", "Lina", "Développeuse", "dev"),
      agent("sam", "Sam", "Développeur", "dev"),
      agent("noe", "Noé", "Testeur", "dev"),
    ],
    mkt: [agent("iris", "Iris", "Rédactrice", "mkt")],
    ceo: [],
  },
  groups: groups ?? [
    group("g1", "dev", "Développeurs", ["lina", "sam", "noe"]),
    group("g2", "dev", "Relecteurs", ["sam", "noe"]),
    group("g3", "mkt", "Rédaction", []),
  ],
  tasks: [
    {
      id: "t1",
      title: "Panier",
      officeId: "dev",
      status: "in_progress",
      agentId: "sam",
      groupId: null,
      pendingQuestion: null,
    },
    {
      id: "t2",
      title: "Tests",
      officeId: "dev",
      status: "in_progress",
      agentId: "noe",
      groupId: null,
      pendingQuestion: null,
    },
    {
      id: "t3",
      title: "Relire la page « Tarifs »",
      officeId: "dev",
      status: "todo",
      agentId: null,
      groupId: "g2",
      pendingQuestion: null,
    },
  ],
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

describe.skipIf(!available)("groupes d'agents (#414) : Chromium réel", () => {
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
      for (const animation of document.getAnimations()) animation.finish();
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
          await page.evaluate(() => {
            for (const animation of document.getAnimations()) animation.finish();
          });
          await page.screenshot({ path: path.join(screenshotDir, `c414-${name}-${width}.png`) });
        }
      };

      const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
      const openGroups = async (page: Page) => {
        await page.getByRole("tab", { name: /^Agents/ }).focus();
        await page.keyboard.press("ArrowRight");
        await page.getByRole("tabpanel", { name: /^Groupes/ }).waitFor();
      };

      it("onglets au clavier, cartes, ordre et disponibilité", async () => {
        await withPage(scenario(), async (page) => {
          await openGroups(page);
          await expectFocus(page, "Groupes · 3");
          await page.getByText("Développement · Lina, Sam, Noé").waitFor();
          await page.getByText("3 membres, dont 1 libre").waitFor();
          await page.getByText("2 membres, tous occupés · 1 tâche en attente").waitFor();
          await page.getByText("Groupe vide : ajoutez un agent").waitFor();
          await page.getByText(/le premier ajouté prend la tâche/).waitFor();
          expect(await layout(page)).toEqual({ small: [], overflow: false });
          await shot(page, "liste");
          expect(await violations(page)).toEqual([]);
          await button(page, "Marketing").click();
          expect(await page.getByText("Développeurs", { exact: true }).count()).toBe(0);
          await page.getByRole("tab", { name: /^Groupes/ }).focus();
          await page.keyboard.press("Home");
          await page.getByRole("tabpanel", { name: /^Agents/ }).waitFor();
        });
      }, 60_000);

      it("création : nom vide, nom pris, puis groupe créé et focus rendu", async () => {
        await withPage(scenario(), async (page) => {
          await openGroups(page);
          await button(page, "Créer un groupe").click();
          const dialog = page.getByRole("dialog", { name: "Nouveau groupe" });
          await dialog.waitFor();
          expect(await dialog.getByRole("radio").count()).toBe(2);
          const name = dialog.getByLabel("Nom du groupe");
          await expect.poll(() => name.evaluate((el) => el === document.activeElement)).toBe(true);
          await dialog.getByRole("button", { name: "Créer le groupe" }).click();
          await dialog.getByText("Donnez un nom au groupe.").waitFor();
          await name.fill("développeurs");
          await dialog.getByRole("checkbox", { name: /^Sam/ }).check();
          await dialog.getByRole("checkbox", { name: /^Lina/ }).check();
          await dialog.getByText("Membres · 2 choisis").waitFor();
          await dialog.getByText("Développeur · n° 1").waitFor();
          await page.keyboard.press("Tab");
          await name.press("Enter");
          await dialog.getByText("Ce groupe existe déjà dans ce bureau.").waitFor();
          await expect.poll(() => name.evaluate((el) => el === document.activeElement)).toBe(true);
          expect(await layout(page)).toEqual({ small: [], overflow: false });
          await shot(page, "nom-pris");
          expect(await violations(page)).toEqual([]);
          await name.fill("Duo");
          await name.press("Enter");
          await dialog.waitFor({ state: "detached" });
          await page.getByText("Groupe « Duo » créé.").waitFor();
          await page.getByText("Développement · Sam, Lina").waitFor();
          await expectFocus(page, "Créer un groupe");
        });
      }, 60_000);

      it("modification : bureau figé, membres ; un envoi en cours retient la fenêtre", async () => {
        await withPage(scenario(), async (page) => {
          await openGroups(page);
          await button(page, "Modifier le groupe Rédaction").click();
          const dialog = page.getByRole("dialog", { name: "Modifier « Rédaction »" });
          await dialog.getByText("Bureau « Marketing »").waitFor();
          expect(await dialog.getByRole("radio").count()).toBe(0);
          await dialog.getByRole("checkbox", { name: /^Iris/ }).check();
          await shot(page, "modification");
          expect(await violations(page)).toEqual([]);
          await page.evaluate(() => Object.assign(window, { __HOLD__: true }));
          await dialog.getByRole("button", { name: "Enregistrer" }).click();
          await dialog.getByText("Enregistrement…").waitFor();
          await page.keyboard.press("Escape");
          await dialog.waitFor();
          await page.evaluate(() =>
            (window as unknown as { __RELEASE__: () => void }).__RELEASE__(),
          );
          await dialog.waitFor({ state: "detached" });
          await page.getByText("Marketing · Iris").waitFor();
          await expectFocus(page, "Modifier le groupe Rédaction");
        });
      }, 60_000);

      it("suppression : refusée avec sa tâche, ou confirmée", async () => {
        await withPage(scenario(), async (page) => {
          await openGroups(page);
          await button(page, "Supprimer le groupe Relecteurs").click();
          const refused = page.getByRole("dialog", {
            name: "Impossible de supprimer « Relecteurs »",
          });
          await refused.getByText("En attente d'un agent du groupe").waitFor();
          await shot(page, "suppression-refusee");
          expect(await violations(page)).toEqual([]);
          await page.keyboard.press("Escape");
          await expectFocus(page, "Supprimer le groupe Relecteurs");
          await button(page, "Supprimer le groupe Relecteurs").click();
          await refused.getByRole("button", { name: "Voir la tâche" }).click();
          await expect.poll(() => page.locator("#opened").textContent()).toBe("t3");
          await page.keyboard.press("Escape");
          await button(page, "Supprimer le groupe Développeurs").click();
          const confirm = page.getByRole("dialog", { name: "Supprimer « Développeurs » ?" });
          await expectFocus(page, "Garder le groupe");
          await shot(page, "suppression");
          await confirm.getByRole("button", { name: "Supprimer le groupe" }).click();
          await confirm.waitFor({ state: "detached" });
          await page.getByText("Groupe « Développeurs » supprimé.").waitFor();
          await expectFocus(page, "Créer un groupe");
        });
      }, 60_000);

      it("premier usage, chargement et panne", async () => {
        await withPage(scenario([]), async (page) => {
          await openGroups(page);
          await page.getByText("Créez votre premier groupe").waitFor();
          await shot(page, "premier-usage");
          expect(await violations(page)).toEqual([]);
          await page.evaluate(() =>
            (window as unknown as { __SET__: (p: object) => void }).__SET__({
              groupsStatus: "unavailable",
            }),
          );
          await page.getByText("Impossible de charger les groupes").waitFor();
          await shot(page, "panne");
          expect(await violations(page)).toEqual([]);
          await button(page, "Réessayer").click();
          expect(await page.evaluate(() => "__RELOADED__" in window)).toBe(true);
          await page.evaluate(() =>
            (window as unknown as { __SET__: (p: object) => void }).__SET__({ status: "loading" }),
          );
          await page.getByText("Chargement de vos groupes…").waitFor();
        });
      }, 60_000);
    });
  }
});
