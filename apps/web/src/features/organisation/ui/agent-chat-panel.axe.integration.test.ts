import { existsSync } from "node:fs";
import { mkdir, readFile, readdir } from "node:fs/promises";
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
 * Audit d'accessibilité (axe-core) de la discussion avec un agent (#404), dans un VRAI Chromium, avec
 * le vrai CSS Tailwind et le vrai composant, en 1280 et 360 px de large. Vérifie aussi le fil
 * (`aria-live="polite"`), le clavier et le focus. Ignoré sans navigateur
 * (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

const NOW = Date.UTC(2026, 11, 30, 14, 30);
const message = (seq: number, author: "user" | "agent", content: string) => ({
  id: `m-${seq}`,
  conversationId: "conv-1",
  seq,
  author,
  content,
  createdAt: NOW - (10 - seq) * 60_000,
});

const BASE = {
  load: "ready",
  conversationId: "conv-1",
  viewing: null,
  messages: [] as unknown[],
  nextBefore: null,
  history: null,
  exchange: null,
  error: null,
};
const TALK = [
  message(1, "user", "Où est gérée l'authentification ?"),
  message(2, "agent", "Dans `src/auth`. <img src=x onerror=alert(1)>"),
  message(3, "user", "Et les rôles ?"),
];

type Scenario = { state: unknown; access: unknown; busyNotice: string | null };

/** Page de l'essai : le vrai composant, des actions enregistrées, le même CSS que l'application. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentChatPanel } from "@/features/organisation/ui/agent-chat-panel";
import { TaskFormDialog } from "@/features/organisation/ui/task-form-dialog";
const scenario = window.__SCENARIO__;
window.__CALLS__ = [];
const record = (name) => (...args) => { window.__CALLS__.push({ name, args }); return Promise.resolve(true); };
const actions = {
  send: record("send"), retry: record("retry"), cancel: record("cancel"), reload: record("reload"),
  loadOlder: record("loadOlder"), startNew: record("startNew"), showHistory: record("showHistory"),
  view: record("view"), remove: record("remove"),
};
function App() {
  const [open, setOpen] = useState(true);
  const [form, setForm] = useState(false);
  return (
    <main className="bg-surface">
      <h1 className="sr-only">Open Space</h1>
      {open && (
        <AgentChatPanel
          agent={{ name: "Camille", role: "Développeuse front-end" }}
          officeName="Studio Web"
          state={scenario.state}
          actions={actions}
          access={scenario.access}
          busyNotice={scenario.busyNotice}
          now={${NOW}}
          timeZone="UTC"
          onClose={() => setOpen(false)}
          onMakeTask={() => setForm(true)}
          makingTask={form}
        />
      )}
      {form && (
        <TaskFormDialog
          mode="create"
          offices={[{ id: "studio", name: "Studio Web" }]}
          initial={{ title: "Corriger la FAQ", description: "Demande : la FAQ", officeId: "studio" }}
          choicesFor={() => []}
          preset={{ agentId: "camille", agentName: "Camille", truncated: false }}
          pending={false}
          error={null}
          onSubmit={(values) => { record("submit")(values); setForm(false); }}
          onClose={() => setForm(false)}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources de la discussion. */
async function stylesheet(): Promise<string> {
  const root = path.dirname(require.resolve("tailwindcss/package.json"));
  const compiler = await compile(await readFile(path.join(SRC, "app/globals.css"), "utf8"), {
    base: root,
    loadStylesheet: async (id, base) => {
      const file = id === "tailwindcss" ? path.join(root, "index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  const chatFiles = (await readdir(UI)).filter(
    (name) =>
      /^((agent-)?chat-|task-form-dialog|choice-group|assignee-choices).*\.tsx?$/.test(name) &&
      !name.includes(".test."),
  );
  const sources = await Promise.all(
    [
      ...chatFiles.map((name) => path.join(UI, name)),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
      path.join(SRC, "shared/ui/button.ts"),
      path.join(SRC, "shared/ui/sub-dialog.tsx"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("discussion avec un agent : axe-core — Chromium réel", () => {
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
    if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  });

  const open = async (width: number, height: number, next: Partial<Scenario>) => {
    scenario = { state: BASE, access: { kind: "available" }, busyNotice: null, ...next };
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(origin);
    return page;
  };

  const violations = async (page: Page) => {
    // Contraste mesuré au pire moment des animations, figées à mi-parcours.
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        const duration = Number(animation.effect?.getTiming().duration ?? 0);
        animation.pause();
        animation.currentTime = duration / 2;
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

  const ETATS: [string, Partial<Scenario>, string][] = [
    ["vide", {}, "Posez une question à Camille"],
    ["chargement", { state: { ...BASE, load: "loading" } }, "Chargement de la discussion"],
    [
      "erreur",
      { state: { ...BASE, load: "error", error: "Le service est indisponible. Réessayez." } },
      "Le service est indisponible. Réessayez.",
    ],
    [
      "réponse en cours, agent occupé",
      {
        state: {
          ...BASE,
          messages: TALK,
          exchange: { phase: "writing", requestId: "r-1", text: "Je regarde" },
        },
        busyNotice: "Camille travaille sur « Page FAQ ». Discuter n'interrompt pas sa tâche.",
      },
      "Je regarde",
    ],
    [
      "délai dépassé",
      { state: { ...BASE, messages: TALK, exchange: { phase: "failed", reason: "timeout" } } },
      "n'a pas répondu en 120 secondes",
    ],
    [
      "hors connexion",
      {
        state: { ...BASE, messages: TALK },
        access: { kind: "offline", reason: "L'ordinateur n'est pas relié." },
      },
      "L'ordinateur n'est pas relié.",
    ],
    [
      "historique",
      {
        state: {
          ...BASE,
          history: [{ id: "conv-0", createdAt: NOW, updatedAt: NOW, endedAt: NOW }],
        },
      },
      "Supprimer",
    ],
    [
      "historique, action refusée",
      {
        state: {
          ...BASE,
          history: [{ id: "conv-0", createdAt: NOW, updatedAt: NOW, endedAt: NOW }],
          error: "Suppression impossible pour le moment.",
        },
      },
      "Suppression impossible pour le moment.",
    ],
    [
      "ancienne conversation, action refusée",
      {
        state: {
          ...BASE,
          viewing: "conv-0",
          messages: TALK,
          error: "Suppression impossible pour le moment.",
        },
      },
      "Suppression impossible pour le moment.",
    ],
  ];

  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 360, height: 740 },
  ]) {
    describe(`${width} px`, () => {
      for (const [name, next, text] of ETATS) {
        it(`${name} : aucune violation, pas de débordement`, async () => {
          const page = await open(width, height, next);
          try {
            await page.getByText(text).first().waitFor();
            if (screenshotDir) {
              await page.screenshot({
                path: path.join(screenshotDir, `chat404-${name}-${width}.png`),
              });
            }
            expect(await violations(page)).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          } finally {
            await page.close();
          }
        }, 60_000);
      }

      it("En faire une tâche : formulaire pré-rempli ; annuler ne crée rien", async () => {
        const page = await open(width, height, {
          state: { ...BASE, messages: TALK.slice(0, 2) },
        });
        const calls = () =>
          page.evaluate(() => (window as unknown as { __CALLS__: { name: string }[] }).__CALLS__);
        try {
          // La feuille mobile glisse à l'ouverture : sans animation, rien ne reste figé par l'audit.
          await page.emulateMedia({ reducedMotion: "reduce" });
          const make = page.getByRole("button", { name: "En faire une tâche" });
          await make.click();
          const dialog = page.getByRole("dialog", { name: "Nouvelle tâche" });
          await dialog.getByText("Assignée à Camille").waitFor();
          const title = dialog.getByRole("textbox", { name: "Titre" });
          expect(await title.inputValue()).toBe("Corriger la FAQ");
          if (screenshotDir) {
            await page.screenshot({ path: path.join(screenshotDir, `chat405-${width}.png`) });
          }
          expect(await violations(page)).toEqual([]);
          await dialog.getByRole("button", { name: "Annuler" }).click();
          await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
          const focused = () => make.evaluate((el) => el === document.activeElement);
          await expect.poll(focused).toBe(true);
          expect(await calls()).toEqual([]);
          expect(await page.getByRole("log").count()).toBe(1);
          await make.click();
          await dialog.getByRole("button", { name: "Créer la tâche" }).click();
          expect(await calls()).toMatchObject([
            { name: "submit", args: [{ title: "Corriger la FAQ", agentId: "camille" }] },
          ]);
          // Le focus revient au bouton : Échap ferme à nouveau la discussion.
          await expect.poll(focused).toBe(true);
          await page.keyboard.press("Escape");
          await expect.poll(() => page.getByRole("region").count()).toBe(0);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("clavier : focus dans le champ, envoi par Entrée, Échap ferme ; fil annoncé", async () => {
        const page = await open(width, height, {
          state: { ...BASE, messages: TALK.slice(0, 2) },
        });
        try {
          const field = page.getByRole("textbox", { name: "Votre message à Camille" });
          await field.waitFor();
          expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
          expect(await page.getByRole("log").getAttribute("aria-live")).toBe("polite");
          await field.fill("Bonjour");
          await page.keyboard.press("Enter");
          await expect.poll(() => field.inputValue()).toBe("");
          const calls = await page.evaluate(
            () => (window as unknown as { __CALLS__: unknown[] }).__CALLS__,
          );
          expect(calls).toContainEqual({ name: "send", args: ["Bonjour"] });
          await page.keyboard.press("Escape");
          await expect.poll(() => page.getByRole("region").count()).toBe(0);
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
