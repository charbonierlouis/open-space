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
 * Audit d'accessibilité (axe-core) de la fenêtre de discussion avec le CEO (#126), dans un VRAI
 * Chromium, avec le vrai CSS Tailwind et le vrai composant, en 1280 et 390 px de large. Les règles
 * WCAG 2.0 / 2.1 / 2.2 A et AA et les bonnes pratiques d'axe doivent toutes passer, y compris le
 * contraste. Vérifie aussi le fil (`role="log"`, `aria-live="polite"`), le clavier et le focus à
 * l'ouverture et à la fermeture. Ignoré sans navigateur (variable OPEN_SPACE_BROWSER_EXECUTABLE, comme
 * #148) ; avec OPEN_SPACE_SCREENSHOT_DIR, une capture est écrite pour chaque écran audité.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

const NOW = Date.UTC(2026, 11, 11, 14, 30);
const message = (
  seq: number,
  author: "user" | "ceo",
  content: string,
  proposal: unknown = null,
) => ({
  id: `m-${seq}`,
  conversationId: "conv-1",
  seq,
  author,
  content,
  proposal,
  createdAt: NOW - (10 - seq) * 60_000,
});
const task = (title: string, agentId = "camille") => ({
  title,
  description: "Rédiger la FAQ du site.",
  officeId: "studio",
  agentId,
  reason: "Camille connaît le site.",
});

const routine = (title: string) => ({
  title,
  description: "Résumer les ventes de la semaine.",
  officeId: "studio",
  agentId: "camille",
  schedule: { kind: "weekly", days: [1, 3], time: { hour: 9, minute: 0 } },
  timeZone: "Europe/Paris",
  reason: "Camille suit déjà les ventes.",
});

const recruitment = (jobTitle: string, reason = "Personne ne relit le code.") => ({
  profileId: "reviewer",
  jobTitle,
  officeId: "studio",
  reason,
});

const BASE = {
  load: "ready",
  loadError: null,
  conversationId: "conv-1",
  messages: [] as unknown[],
  hasMore: false,
  loadingOlder: false,
  unreadCount: 0,
  availability: "available",
  exchange: null as unknown,
  sendError: null,
  proposals: {} as Record<string, unknown>,
  lapsedProposals: [] as string[],
};

const FULL = {
  ...BASE,
  hasMore: true,
  messages: [
    message(1, "user", "Où en est l'équipe ?"),
    message(2, "user", "Et qui est libre ?"),
    message(3, "ceo", "Camille travaille sur la page d'accueil. Boris est libre."),
    message(4, "user", "Il faudrait une page FAQ"),
    message(5, "ceo", "Je propose cette tâche.", {
      task: task("Page FAQ"),
      decision: { status: "pending" },
    }),
    message(6, "ceo", "Et celle-ci, déjà prête.", {
      task: task("Page contact"),
      decision: { status: "accepted", taskId: "t-7", at: NOW },
    }),
    message(7, "ceo", "Celle-là, si vous voulez.", {
      task: task("Refonte du logo"),
      decision: { status: "declined", at: NOW },
    }),
    message(8, "ceo", "<img src=x onerror=alert(1)> **gras** & <b>balise</b>"),
    // Réponse réduite à sa carte (texte vide) et réponse dont la proposition n'est plus valable.
    message(9, "ceo", "", { task: task("Page tarifs"), decision: { status: "pending" } }),
    message(10, "ceo", "Je proposais Camille, mais elle a quitté l'équipe."),
    // Cartes « Routine proposée » (#223) : en attente (seule, sans texte), créée, refusée.
    message(11, "ceo", "", {
      routine: routine("Rapport hebdomadaire"),
      decision: { status: "pending" },
    }),
    message(12, "ceo", "Et un point mensuel ?", {
      routine: routine("Point mensuel"),
      decision: { status: "accepted", routineId: "ro-3", at: NOW },
    }),
    message(13, "ceo", "Ou un bilan quotidien ?", {
      routine: routine("Bilan quotidien"),
      decision: { status: "declined", at: NOW },
    }),
    // Cartes « Recrutement proposé » (#304) : en attente (raison à la borne), acceptée, refusée.
    message(14, "ceo", "", {
      recruitment: recruitment("Relectrice de code", "Relire évite des bugs. ".repeat(21).trim()),
      decision: { status: "pending" },
    }),
    message(15, "ceo", "Et pour les tests ?", {
      recruitment: recruitment("Testeuse"),
      decision: { status: "accepted", agentId: "rose", agentName: "Rose (2)", at: NOW },
    }),
    message(16, "ceo", "Et un rédacteur ?", {
      recruitment: recruitment("Rédacteur"),
      decision: { status: "declined", at: NOW },
    }),
  ],
  proposals: { "m-5": { busy: false, error: null } },
  lapsedProposals: ["m-10"],
};

type Scenario = { state: typeof BASE; minimized: boolean };

/** Page de l'essai : le vrai composant, des actions enregistrées, le même CSS que l'application. */
const HARNESS = `
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CeoChatWindow } from "@/features/organisation/ui/ceo-chat-window";
const scenario = window.__SCENARIO__;
window.__CALLS__ = [];
const record = (name) => (...args) => { window.__CALLS__.push({ name, args }); return Promise.resolve(true); };
const actions = {
  send: record("send"), retry: record("retry"), cancel: record("cancel"), loadOlder: record("loadOlder"),
  reload: record("reload"), startNew: record("startNew"), accept: record("accept"), decline: record("decline"),
};
const directory = {
  officeName: (id) => (id === "studio" ? "Studio Web" : id === "api" ? "API" : null),
  agentName: (id) => (id === "camille" ? "Camille" : id === "boris" ? "Boris" : null),
  team: [
    { agentId: "camille", name: "Camille", role: "Dév front", officeId: "studio", officeName: "Studio Web" },
    { agentId: "boris", name: "Boris", role: "Dév back", officeId: "api", officeName: "API" },
  ],
};
function App() {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(scenario.minimized);
  const [state, setState] = useState(scenario.state);
  useEffect(() => { window.__setState = setState; }, []);
  return (
    <main className="p-6">
      <h1 className="text-xl font-bold">Open Space</h1>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="rounded-xl bg-[#4F46E5] px-4 py-2 font-bold text-white">Messages</button>
      {open && (
        <CeoChatWindow
          state={state}
          actions={actions}
          directory={directory}
          now={${NOW}}
          timeZone="UTC"
          minimized={minimized}
          onToggleMinimized={() => setMinimized((v) => !v)}
          onClose={() => setOpen(false)}
          onOpenTask={record("openTask")}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources de la fenêtre. */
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
    (name) => /^ceo-chat-.*\.tsx?$/.test(name) && !name.includes(".test."),
  );
  const sources = await Promise.all(
    [
      ...chatFiles.map((name) => path.join(UI, name)),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),

      path.join(SRC, "shared/ui/button.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("fenêtre de discussion avec le CEO : axe-core — Chromium réel", () => {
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

  const open = async (width: number, height: number, state: unknown, minimized = false) => {
    scenario = { state: state as typeof BASE, minimized };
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
      await page.screenshot({ path: path.join(screenshotDir, `chat126-${name}-${width}.png`) });
    }
  };

  const calls = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { __CALLS__: { name: string; args: unknown[] }[] }).__CALLS__,
    );

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      if (width < 640) {
        it("mobile : plein écran, pas de bouton Réduire", async () => {
          const page = await open(width, height, FULL);
          try {
            await page.getByRole("button", { name: "Messages", exact: true }).click();
            const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
            await dialog.getByRole("log").waitFor();
            expect(
              await dialog.getByRole("button", { name: /Réduire la discussion/ }).count(),
            ).toBe(0);
            const box = await dialog.boundingBox();
            expect(box).toMatchObject({ x: 0, y: 0, width, height });
          } finally {
            await page.close();
          }
        }, 60_000);
      }

      it("discussion complète : fil en role=log, texte brut, aucune violation", async () => {
        const page = await open(width, height, FULL);
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const log = dialog.getByRole("log");
          await log.waitFor();
          expect(await log.getAttribute("aria-live")).toBe("polite");
          // Le texte du modèle est affiché tel quel, jamais interprété.
          await dialog.getByText("<img src=x onerror=alert(1)>", { exact: false }).waitFor();
          expect(await log.locator("img, b").count()).toBe(0);
          await expect(
            dialog.getByRole("article", { name: /Tâche proposée : Page FAQ/ }).count(),
          ).resolves.toBe(1);
          await shot(page, "discussion", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
          expect(audit.passes).toBeGreaterThan(10);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("focus : à l'ouverture dans le champ, Échap ferme et rend le focus au bouton", async () => {
        const page = await open(width, height, FULL);
        try {
          const trigger = page.getByRole("button", { name: "Messages", exact: true });
          await trigger.focus();
          await trigger.click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const field = dialog.getByRole("textbox", { name: "Votre message au CEO" });
          await field.waitFor();
          expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "detached" });
          expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("clavier : Entrée envoie, Maj+Entrée va à la ligne, le bouton Envoyer se focalise", async () => {
        const page = await open(width, height, {
          ...BASE,
          messages: [message(1, "ceo", "Bonjour")],
        });
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const field = dialog.getByRole("textbox", { name: "Votre message au CEO" });
          await field.fill("Où en est l'équipe ?");
          await page.keyboard.press("Shift+Enter");
          await page.keyboard.type("Merci");
          expect(await field.inputValue()).toBe("Où en est l'équipe ?\nMerci");
          await page.keyboard.press("Enter");
          await expect
            .poll(async () => (await calls(page)).filter((c) => c.name === "send").length)
            .toBe(1);
          expect((await calls(page)).find((c) => c.name === "send")?.args[0]).toBe(
            "Où en est l'équipe ?\nMerci",
          );
          await expect.poll(() => field.inputValue()).toBe("");
          await field.fill("Encore");
          await page.keyboard.press("Tab");
          const send = dialog.getByRole("button", { name: "Envoyer" });
          expect(await send.evaluate((el) => el === document.activeElement)).toBe(true);
          await page.keyboard.press("Enter");
          await expect
            .poll(async () => (await calls(page)).filter((c) => c.name === "send").length)
            .toBe(2);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("carte de proposition : Créer la tâche, Non merci, lien vers la tâche créée", async () => {
        const page = await open(width, height, FULL);
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const card = dialog.getByRole("article", { name: /Tâche proposée : Page FAQ/ });
          await card.getByText("Camille connaît le site.").waitFor();
          await card.getByRole("button", { name: "Créer la tâche" }).click();
          await card.getByRole("button", { name: "Non merci" }).click();
          expect((await calls(page)).map((c) => c.name)).toEqual(["accept", "decline"]);
          const done = dialog.getByRole("article", { name: /Tâche proposée : Page contact/ });
          await done.getByText("Tâche créée").waitFor();
          await done.getByRole("button", { name: "Voir la tâche" }).click();
          expect((await calls(page)).at(-1)).toMatchObject({ name: "openTask", args: ["t-7"] });
        } finally {
          await page.close();
        }
      }, 60_000);

      it("carte de routine : mêmes rôles et libellés que la tâche, au clavier, sans « Modifier »", async () => {
        const page = await open(width, height, FULL);
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const card = dialog.getByRole("article", {
            name: "Routine proposée : Rapport hebdomadaire",
          });
          // Les six informations : titre, consigne, bureau, agent, planning, 3 exécutions, raison.
          await card.getByRole("heading", { name: "Rapport hebdomadaire" }).waitFor();
          await card.getByText("Résumer les ventes de la semaine.").waitFor();
          await card.getByText("Studio Web").waitFor();
          await card.getByText("Camille", { exact: true }).waitFor();
          await card.getByText("Lun., mer. à 9:00").waitFor();
          expect(await card.getByRole("listitem").count()).toBe(3);
          await card.getByText("Camille suit déjà les ventes.").waitFor();
          expect(await card.getByRole("button", { name: "Modifier" }).count()).toBe(0);
          await shot(page, "routine", width);
          // Au clavier : le bouton se focalise, Entrée crée ; Tab mène à « Non merci ».
          const create = card.getByRole("button", { name: "Créer la routine" });
          await create.focus();
          expect(await create.evaluate((el) => el === document.activeElement)).toBe(true);
          await page.keyboard.press("Enter");
          expect((await calls(page)).at(-1)).toMatchObject({ name: "accept", args: ["m-11"] });
          await page.keyboard.press("Tab");
          const decline = card.getByRole("button", { name: "Non merci" });
          expect(await decline.evaluate((el) => el === document.activeElement)).toBe(true);
          await page.keyboard.press("Enter");
          expect((await calls(page)).at(-1)).toMatchObject({ name: "decline", args: ["m-11"] });
          // Résultats d'une routine créée ou refusée : annoncés en texte, sans bouton.
          const created = dialog.getByRole("article", { name: "Routine proposée : Point mensuel" });
          await created.getByText("Routine créée").waitFor();
          expect(await created.getByRole("button").count()).toBe(0);
          const declined = dialog.getByRole("article", {
            name: "Routine proposée : Bilan quotidien",
          });
          await declined.getByText("Proposition refusée").waitFor();
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("carte de recrutement : lisible, au clavier, raison longue tronquée, aucune violation", async () => {
        const page = await open(width, height, FULL);
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const card = dialog.getByRole("article", {
            name: "Recrutement proposé : Relectrice de code",
          });
          await card.getByRole("heading", { name: "Relectrice de code" }).waitFor();
          await card.getByText("Studio Web").waitFor();
          expect(await card.getByText("Agent", { exact: true }).count()).toBe(0);
          expect(await card.getByRole("button", { name: "Modifier" }).count()).toBe(0);
          // La raison est coupée par le style (le texte entier reste lisible à la voix) sans débordement.
          const reason = card.getByText(/^Relire évite des bugs/);
          expect(await reason.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
          expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          await card.scrollIntoViewIfNeeded();
          await shot(page, "recrutement", width);
          const accept = card.getByRole("button", { name: "Accepter" });
          await accept.focus();
          await page.keyboard.press("Enter");
          expect((await calls(page)).at(-1)).toMatchObject({ name: "accept", args: ["m-14"] });
          await page.keyboard.press("Tab");
          const decline = card.getByRole("button", { name: "Refuser" });
          expect(await decline.evaluate((el) => el === document.activeElement)).toBe(true);
          await page.keyboard.press("Enter");
          expect((await calls(page)).at(-1)).toMatchObject({ name: "decline", args: ["m-14"] });
          const hired = dialog.getByRole("article", { name: "Recrutement proposé : Testeuse" });
          await hired.getByText("Accepté : Rose (2) a rejoint l'équipe").waitFor();
          expect(await hired.getByRole("button").count()).toBe(0);
          const refused = dialog.getByRole("article", { name: "Recrutement proposé : Rédacteur" });
          await refused.getByText("Refusé", { exact: true }).waitFor();
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      const RAISONS: [string, string][] = [
        ["un mot très long", "a".repeat(120)],
        [
          "une adresse web",
          "Voir https://github.com/charbonierlouis/open-space/commit/868b812b4f0e4d7a9c3b5e6f7a8b9c0d1e2f3a4b",
        ],
      ];
      for (const [name, reason] of RAISONS) {
        it(`carte de recrutement : une raison contenant ${name} ne déborde pas`, async () => {
          const page = await open(width, height, {
            ...BASE,
            messages: [
              message(1, "ceo", "", {
                recruitment: recruitment("Relectrice de code", reason),
                decision: { status: "pending" },
              }),
            ],
          });
          try {
            await page.getByRole("button", { name: "Messages", exact: true }).click();
            const card = page.getByRole("article", { name: /^Recrutement proposé/ });
            await card.waitFor();
            expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
          } finally {
            await page.close();
          }
        }, 60_000);
      }

      const REPONSES: [string, unknown, string][] = [
        [
          "Accepter",
          { status: "accepted", agentId: "rose", agentName: "Rose", at: NOW },
          "Accepté : Rose a rejoint l'équipe",
        ],
        ["Refuser", { status: "declined", at: NOW }, "Refusé"],
      ];
      for (const [button, decision, result] of REPONSES) {
        it(`carte de recrutement : après « ${button} », le focus va au résultat`, async () => {
          const stateWith = (status: unknown, busy: boolean) => ({
            ...BASE,
            messages: [
              message(1, "ceo", "", {
                recruitment: recruitment("Relectrice de code"),
                decision: status,
              }),
            ],
            proposals: { "m-1": { busy, error: null } },
          });
          const page = await open(width, height, stateWith({ status: "pending" }, false));
          const setState = (state: unknown) =>
            page.evaluate(
              (next) =>
                (window as unknown as { __setState: (s: unknown) => void }).__setState(next),
              state,
            );
          try {
            await page.getByRole("button", { name: "Messages", exact: true }).click();
            const card = page.getByRole("article", { name: /^Recrutement proposé/ });
            await card.getByRole("button", { name: button }).focus();
            await page.keyboard.press("Enter");
            await setState(stateWith({ status: "pending" }, true));
            await setState(stateWith(decision, false));
            await card.getByText(result, { exact: true }).waitFor();
            await expect
              .poll(() => page.evaluate(() => document.activeElement?.textContent))
              .toBe(result);
          } finally {
            await page.close();
          }
        }, 60_000);
      }

      it("Modifier : formulaire étiqueté, corrections envoyées, aucune violation", async () => {
        const page = await open(width, height, FULL);
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          const card = dialog.getByRole("article", { name: /Tâche proposée : Page FAQ/ });
          await card.getByRole("button", { name: "Modifier" }).click();
          const title = card.getByRole("textbox", { name: "Titre" });
          expect(await title.evaluate((el) => el === document.activeElement)).toBe(true);
          await title.fill("FAQ complète");
          await card.getByRole("combobox", { name: "Agent" }).selectOption("boris");
          await shot(page, "modifier", width);
          expect((await violations(page)).violations).toEqual([]);
          await card.getByRole("button", { name: "Créer la tâche" }).click();
          expect((await calls(page)).at(-1)).toMatchObject({
            name: "accept",
            args: ["m-5", { title: "FAQ complète", agentId: "boris", officeId: "api" }],
          });
        } finally {
          await page.close();
        }
      }, 60_000);

      it("carte en erreur et carte occupée : aucune violation", async () => {
        const page = await open(width, height, {
          ...FULL,
          proposals: { "m-5": { busy: false, error: "Cet agent n'est plus dans l'équipe." } },
        });
        try {
          await page.getByRole("button", { name: "Messages", exact: true }).click();
          const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
          await dialog
            .getByRole("alert")
            .getByText("Cet agent n'est plus dans l'équipe.")
            .waitFor();
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      const ETATS: [string, unknown, string][] = [
        ["vide", BASE, "Posez une question au CEO"],
        ["chargement", { ...BASE, load: "loading" }, "Chargement de la discussion"],
        [
          "erreur",
          { ...BASE, load: "error", loadError: "Impossible de charger l'historique." },
          "Impossible de charger l'historique.",
        ],
        [
          "hors connexion",
          {
            ...BASE,
            availability: "offline",
            messages: [message(1, "user", "Bonjour")],
            exchange: { phase: "queued", messageId: "m-1" },
          },
          "Le CEO répondra quand votre ordinateur sera relié.",
        ],
        [
          "indisponible",
          { ...BASE, availability: "outdated", messages: [message(1, "ceo", "Bonjour")] },
          "mettez à jour l'assistant",
        ],
        [
          "le CEO écrit",
          {
            ...BASE,
            messages: [message(1, "user", "Où en est l'équipe ?")],
            exchange: {
              phase: "writing",
              messageId: "m-1",
              requestId: "r",
              text: "",
              proposal: null,
            },
          },
          "Le CEO écrit…",
        ],
        [
          "texte au fil de l'eau",
          {
            ...BASE,
            messages: [message(1, "user", "Où en est l'équipe ?")],
            exchange: {
              phase: "writing",
              messageId: "m-1",
              requestId: "r",
              text: "Camille travaille sur l'accueil",
              proposal: null,
            },
          },
          "Camille travaille sur l'accueil",
        ],
        [
          "échec",
          {
            ...BASE,
            messages: [message(1, "user", "Bonjour")],
            exchange: {
              phase: "failed",
              messageId: "m-1",
              reason: "timeout",
              message: "Le CEO a mis trop de temps à répondre.",
              canRetry: true,
            },
          },
          "Le CEO a mis trop de temps à répondre.",
        ],
      ];
      for (const [name, state, expected] of ETATS) {
        it(`état « ${name} » : annoncé et sans violation`, async () => {
          const page = await open(width, height, state);
          try {
            await page.getByRole("button", { name: "Messages", exact: true }).click();
            const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
            await dialog.getByText(expected, { exact: false }).first().waitFor();
            await shot(page, name.replaceAll(" ", "-"), width);
            expect((await violations(page)).violations).toEqual([]);
          } finally {
            await page.close();
          }
        }, 60_000);
      }

      // Sur mobile la fenêtre occupe tout l'écran : on la ferme, on ne la réduit pas.
      it.skipIf(width < 640)(
        "réduite : seul l'en-tête reste, aria-expanded le dit, et on peut la rouvrir",
        async () => {
          const page = await open(width, height, FULL, true);
          try {
            await page.getByRole("button", { name: "Messages", exact: true }).click();
            const dialog = page.getByRole("dialog", { name: "Discussion avec le CEO" });
            const toggle = dialog.getByRole("button", { name: /Agrandir la discussion/ });
            expect(await toggle.getAttribute("aria-expanded")).toBe("false");
            expect(await dialog.getByRole("log").count()).toBe(0);
            await shot(page, "reduite", width);
            expect((await violations(page)).violations).toEqual([]);
            await toggle.click();
            await dialog.getByRole("log").waitFor();
          } finally {
            await page.close();
          }
        },
        60_000,
      );
    });
  }
});
