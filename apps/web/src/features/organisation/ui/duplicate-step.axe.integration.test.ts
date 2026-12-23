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
import { AGENT_FIRST_NAMES } from "../domain/agent-name-proposal";

/**
 * Parcours « Dupliquer » (#444) dans un VRAI Chromium : la vraie boutique, la vraie session, sur la
 * fausse API (seules les racines de composition sont remplacées), en 1280 et 390 px, avec axe-core.
 * Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE) ; captures avec OPEN_SPACE_SCREENSHOT_DIR.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

/** Le monde de la page : la fausse API, pilotable depuis le test (`window.__WORLD__`). */
const WORLD = `
import { FakeOrganisationApi } from "@/testing/fake-organisation-api";
import { FakeToolsApi } from "@/features/organisation/infrastructure/fake-tools-api";
import { createTestSession } from "@/testing/organisation-session";
import { agentFixture, customProfileFixture, officeFixture, toolFixture } from "@/testing/organisation-fixtures";

export const api = new FakeOrganisationApi({
  offices: [
    officeFixture({ id: "a", name: "Studio", seats: 4 }),
    officeFixture({ id: "b", name: "Annexe", seats: 3, slot: { x: 1, y: 0 },
      toolAccess: { mode: "explicit", toolIds: ["web"] } }),
    officeFixture({ id: "c", name: "Placard", seats: 1, slot: { x: 2, y: 0 } }),
  ],
  agents: [
    agentFixture({ id: "src", officeId: "a", name: "Rose", profileId: "reviewer",
      systemPrompt: "Tu es {{nom}}.", requestableTools: ["Bash"], toolApproval: "ask_always",
      model: "opus", appearance: { color: "#8b5cf6" }, skillLevels: { deploy: "auto" },
      toolAccess: { mode: "explicit", toolIds: ["docs", "web"] } }),
    agentFixture({ id: "old", officeId: "c", name: "Ada", profileId: "qa-tester" }),
  ],
});
api.companyToolIds = ["docs", "web"];
export const tools = new FakeToolsApi([
  toolFixture({ id: "docs", name: "Documentation" }),
  toolFixture({ id: "web", name: "Veille" }),
]);
// Variantes du monde, choisies par l'adresse de la page.
const variant = new URLSearchParams(window.location.search);
if (variant.has("custom")) {
  // « Mes agents » : Tom est embauché, Adèle ne l'est pas. La lecture des profils traîne.
  api.customProfiles = [
    customProfileFixture({ id: "profile-1", name: "Tom" }),
    customProfileFixture({ id: "profile-2", name: "Adèle" }),
  ];
  api.agents.push(agentFixture({ id: "tom", officeId: "a", name: "Tom", profileId: "profile-1",
    role: "Relecteur maison", requestableTools: [] }));
  const list = api.listCatalogue.bind(api);
  api.listCatalogue = () => new Promise((resolve) => setTimeout(resolve, 800)).then(list);
}
if (variant.has("nooffice")) {
  // Aucun bureau où recruter : seul le bureau du CEO subsiste (la source y est rangée).
  api.offices.splice(0, 3, officeFixture({ id: "a", name: "Direction", kind: "ceo" }));
  api.agents.splice(1, 1);
}
let release = () => {};
if (variant.has("hold")) {
  const gate = new Promise((resolve) => { release = resolve; });
  const create = api.duplicateAgent.bind(api);
  api.duplicateAgent = async (...args) => { await gate; return create(...args); };
}
export const session = createTestSession(api);
window.__WORLD__ = { api, tools, session, release: () => release() };
`;

const COMPOSE: Record<string, string> = {
  "compose-organisation-session": `import { session } from "virtual:world";
    export const composeOrganisationSession = () => session;`,
  "compose-custom-catalogue": `import { api } from "virtual:world";
    export const composeCustomCatalogue = () => api;`,
  "compose-tools": `import { tools } from "virtual:world";
    export const composeTools = () => tools;`,
};

const fakes: Plugin = {
  name: "faux",
  setup(bundler) {
    bundler.onResolve({ filter: /^virtual:world$/ }, () => ({ path: "world", namespace: "faux" }));
    bundler.onResolve(
      { filter: /compose-(organisation-session|custom-catalogue|tools)$/ },
      (args) => ({
        path: path.basename(args.path),
        namespace: "faux",
      }),
    );
    bundler.onLoad({ filter: /.*/, namespace: "faux" }, (args) => ({
      contents: args.path === "world" ? WORLD : (COMPOSE[args.path] ?? ""),
      loader: "ts",
      resolveDir: WEB_ROOT,
    }));
  },
};

const HARNESS = `
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AgentShop } from "@/features/organisation/ui/agent-shop";
import { ModalWindow } from "@/shared/ui/modal-window";
import { OrganisationProvider } from "@/features/organisation/ui/organisation-provider";
window.__HIRED__ = [];
window.__BUILD__ = 0;
const shop = (
  <AgentShop onBuild={() => { window.__BUILD__ += 1; }}
    onHired={(agent, officeId) => window.__HIRED__.push({ name: agent.name, officeId })} />
);
// ?modal : la boutique dans la vraie fenêtre, qu'on peut fermer et rouvrir.
function Window() {
  const [open, setOpen] = useState(true);
  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>Ouvrir la boutique</button>
      {open && (
        <ModalWindow title="Boutique d'agents" subtitle="Recrutez un agent" wide onClose={() => setOpen(false)}>
          {shop}
        </ModalWindow>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(
  <OrganisationProvider>
    {new URLSearchParams(window.location.search).has("modal") ? <Window /> : (
      <main className="p-5">
        <h1 className="text-2xl font-bold">Open Space</h1>
        <h2 className="text-xl font-bold">Boutique d'agents</h2>
        {shop}
      </main>
    )}
  </OrganisationProvider>
);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources de l'interface. */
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
        .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
        .map((name) => path.join(folder, name)),
    ),
  );
  const sources = await Promise.all(files.flat().map((file) => readFile(file, "utf8")));
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

interface World {
  release(): void;
  api: {
    agents: {
      id: string;
      name: string;
      officeId: string;
      profileId: string | null;
      role: string;
      systemPrompt: string;
      model: string;
      appearance: { color: string };
      toolAccess: { mode: string; toolIds?: string[] };
    }[];
    duplicated: { request: Record<string, unknown> }[];
    companyToolIds: string[];
    duplicateAgent(...args: unknown[]): Promise<unknown>;
    duplicateFailure: unknown;
    duplicatedDespiteFailure: boolean;
    readFailure: unknown;
  };
  session: { refresh(): Promise<void> };
  tools: { remove(toolId: string): Promise<unknown> };
}

describe.skipIf(!available)("dupliquer un agent : parcours et axe-core — Chromium réel", () => {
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
      plugins: [fakes],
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

  const open = async (width: number, height: number, query = "") => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(20_000);
    await page.goto(`${origin}/${query}`);
    await page.getByRole("button", { name: "Dupliquer Rose" }).waitFor();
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

  const shot = async (page: Page, name: string) => {
    if (screenshotDir) {
      const width = page.viewportSize()?.width;
      await page.screenshot({
        path: path.join(screenshotDir, `duplicate444-${name}-${width}.png`),
        fullPage: true,
      });
    }
  };

  const world = <T>(page: Page, run: (w: World) => T) =>
    page.evaluate(`(${run.toString()})(window.__WORLD__)`) as Promise<Awaited<T>>;

  const duplicate = async (page: Page) => {
    await page.getByRole("button", { name: "Dupliquer Rose" }).click();
    await page.getByRole("heading", { name: "Dupliquer Rose" }).waitFor();
    return page.getByRole("textbox", { name: "Nom" });
  };
  const create = (page: Page) => page.getByRole("button", { name: /^Créer (?!un agent)/ });
  /** Passe à la couleur voisine de celle proposée : une couleur réellement choisie. */
  const pickOtherColor = async (page: Page) => {
    const colors = page.getByRole("group", { name: "Couleur" }).locator("input:checked");
    const proposed = await colors.inputValue();
    await colors.press("ArrowRight");
    const picked = await colors.inputValue();
    expect(picked).not.toBe(proposed);
    return picked;
  };
  const hired = (page: Page) =>
    page.evaluate(() => (window as unknown as { __HIRED__: unknown[] }).__HIRED__);
  const focusedText = (page: Page) =>
    page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    describe(`${width} px`, () => {
      it("boutique : seules les cartes embauchées proposent « Dupliquer » ; source non restreinte bloquée avec sa raison", async () => {
        const page = await open(width, height);
        try {
          expect(await page.getByRole("button", { name: /^Dupliquer / }).count()).toBe(2);
          const blocked = page.getByRole("button", { name: "Dupliquer Ada" });
          expect(await blocked.getAttribute("aria-disabled")).toBe("true");
          const reason = page.getByText("Restreignez d'abord Ada dans sa fiche.");
          expect(await reason.isVisible()).toBe(true);
          expect(await blocked.getAttribute("aria-describedby")).toContain(
            await reason.getAttribute("id"),
          );
          await blocked.click({ force: true });
          expect(await page.getByRole("heading", { name: "Dupliquer Ada" }).count()).toBe(0);
          await shot(page, "boutique");
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("étape : préremplissages, droits réels, focus ; Échap et retour ne créent rien", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          expect(await focusedText(page)).toBe("Dupliquer Rose");
          const proposed = await name.inputValue();
          expect(proposed).not.toBe("");
          expect(await name.getAttribute("maxlength")).toBe("80");
          expect(await page.getByRole("radio", { name: /^Opus/ }).isChecked()).toBe(true);
          expect(await page.getByRole("radio", { name: "Violet", exact: true }).isChecked()).toBe(
            false,
          );
          await page.getByRole("heading", { name: "Droits copiés depuis Rose" }).waitFor();
          await page.getByText(/sans vous demander\./).waitFor();
          await page
            .getByText("80 caractères au plus. Proposé automatiquement, modifiable.")
            .waitFor();
          await page.getByText(/· La copie s'installera au premier poste libre/).waitFor();
          await page
            .getByRole("group", {
              name: `Bureau d${/^[aeiouhéè]/i.test(proposed) ? "'" : "e "}${proposed}`,
            })
            .waitFor();
          await page.getByText("Projet : open-space · 3 postes libres").first().waitFor();
          expect(await create(page).textContent()).toContain(proposed);
          await shot(page, "etape");
          expect((await violations(page)).violations).toEqual([]);
          await name.press("Escape");
          const trigger = page.getByRole("button", { name: "Dupliquer Rose" });
          expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
          await duplicate(page);
          await page.getByRole("button", { name: "Boutique" }).click();
          expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
          expect(await world(page, (w) => w.api.duplicated.length)).toBe(0);
          await duplicate(page);
          await page.getByRole("button", { name: "Ouvrir un nouveau bureau" }).click();
          expect(
            await page.evaluate(() => (window as unknown as { __BUILD__: number }).__BUILD__),
          ).toBe(1);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("nom : pris, vide, stable aux relectures ; couleur de la source signalée", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          const proposed = await name.inputValue();
          await name.fill(" rose ");
          await page.getByText("Ce nom est déjà pris.").waitFor();
          expect(await name.getAttribute("aria-invalid")).toBe("true");
          const described = await name.getAttribute("aria-describedby");
          expect(await page.locator(`[id="${described}"]`).textContent()).toBe(
            "Ce nom est déjà pris.",
          );
          expect(await create(page).isDisabled()).toBe(true);
          await name.fill("");
          await page.getByText("Saisissez un nom.").waitFor();
          expect(await create(page).isDisabled()).toBe(true);
          await name.fill(proposed);
          await page.evaluate((taken) => {
            const { api, session } = (window as unknown as { __WORLD__: World }).__WORLD__;
            api.agents.push({ ...api.agents[0]!, id: "autre", name: taken, profileId: null });
            // Relecture silencieuse, comme pendant le travail en direct.
            return session.refresh();
          }, proposed);
          await page.getByText("Ce nom est déjà pris.").waitFor();
          expect(await name.inputValue()).toBe(proposed);
          await page.getByRole("radio", { name: "Violet", exact: true }).check({ force: true });
          await page.getByText("Même couleur que Rose : vous risquez de les confondre.").waitFor();
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("bureau et outils : recalcul depuis la source, outils retirés nommés, bureau complet grisé", async () => {
        const page = await open(width, height);
        try {
          await duplicate(page);
          expect(await page.getByRole("radio", { name: /Placard/ }).isDisabled()).toBe(true);
          await page.getByText("Annexe", { exact: true }).click();
          await page
            .getByText(/^Documentation n'est pas proposé dans « Annexe » : .+ ne l'aura pas\.$/)
            .waitFor();
          await shot(page, "outils");
          expect((await violations(page)).violations).toEqual([]);
          await page.getByText("Studio", { exact: true }).click();
          expect(await page.getByText(/n'est pas proposé/).count()).toBe(0);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("création : un double envoi ne crée qu'un agent, avec le nom et la couleur choisis", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await page.getByRole("radio", { name: "Bleu", exact: true }).check({ force: true });
          // Deux soumissions dans la même tâche, avant tout rerendu.
          await page.evaluate(() => {
            const form = document.querySelector("form")!;
            form.requestSubmit();
            form.requestSubmit();
          });
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(await hired(page)).toEqual([{ name: "Xavier", officeId: "a" }]);
          expect(await world(page, (w) => w.api.duplicated.map((d) => d.request))).toEqual([
            { officeId: "a", name: "Xavier", color: "#3b82f6" },
          ]);
          expect(await world(page, (w) => w.api.agents.length)).toBe(3);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("source renvoyée pendant la saisie : refus annoncé, saisie conservée", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await world(page, (w) => w.api.agents.splice(0, 1));
          await create(page).click();
          const gone = "Cet agent n'existe plus. Rien n'a été créé : revenez à la boutique.";
          await page.getByRole("alert").filter({ hasText: gone }).waitFor();
          expect(await focusedText(page)).toBe(gone);
          expect(await create(page).isDisabled()).toBe(true);
          expect(await name.inputValue()).toBe("Xavier");
          await page.getByRole("heading", { name: "Dupliquer Rose" }).waitFor();
          expect(await world(page, (w) => w.api.agents.length)).toBe(1);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("nom refusé par le serveur : message sous le champ ; base indisponible : étape conservée", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await world(page, (w) => {
            w.api.duplicateFailure = {
              kind: "rejected",
              code: "agent_name_taken",
              message: "Ce nom est déjà pris.",
            };
          });
          await create(page).click();
          await page.getByText("Ce nom est déjà pris.").waitFor();
          expect(await name.inputValue()).toBe("Xavier");
          expect(await name.evaluate((el) => el === document.activeElement)).toBe(true);
          await name.fill("Wendy");
          await world(page, (w) => {
            w.api.duplicateFailure = { kind: "unavailable" };
            w.api.readFailure = { kind: "unavailable" };
          });
          await create(page).click();
          await page
            .getByRole("alert")
            .filter({ hasText: "La copie n'a pas pu être créée." })
            .waitFor();
          expect(await name.inputValue()).toBe("Wendy");
        } finally {
          await page.close();
        }
      }, 60_000);

      it("échec sans réponse alors que la copie existe : on ne dit pas qu'elle n'a pas été créée", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await world(page, (w) => {
            w.api.duplicateFailure = { kind: "unavailable" };
            w.api.duplicatedDespiteFailure = true;
          });
          await create(page).click();
          await page
            .getByRole("alert")
            .filter({ hasText: "Xavier est pourtant déjà dans votre équipe" })
            .waitFor();
          expect(await page.getByText(/n'a pas pu être créée/).count()).toBe(0);
          expect(await create(page).isDisabled()).toBe(true);
        } finally {
          await page.close();
        }
      }, 60_000);

      const loseResponse = async (page: Page) => {
        await world(page, (w) => {
          w.api.duplicateFailure = { kind: "unavailable" };
          w.api.duplicatedDespiteFailure = true;
          w.api.readFailure = { kind: "unavailable" };
        });
        await create(page).click();
        await page.getByRole("alert").filter({ hasText: "n'a pas pu être créée" }).waitFor();
      };
      const already = (page: Page) =>
        page.getByRole("alert").filter({ hasText: "Xavier est pourtant déjà dans votre équipe" });

      it("réponse perdue puis réessai refusé pour nom pris : la copie est reconnue, pas de seconde", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await loseResponse(page);
          // La base revient pendant le second envoi : refus « nom pris », relecture réussie.
          await world(page, (w) => {
            w.api.duplicateFailure = null;
            const send = w.api.duplicateAgent.bind(w.api);
            w.api.duplicateAgent = (...args) => {
              w.api.readFailure = null;
              return send(...args);
            };
          });
          await create(page).click();
          await already(page).waitFor();
          expect(await page.getByText("Ce nom est déjà pris.").count()).toBe(0);
          expect(await create(page).isDisabled()).toBe(true);
          expect(await world(page, (w) => w.api.agents.length)).toBe(3);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("réponse perdue puis nom changé : la liste est relue avant de renvoyer, une seule copie", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await loseResponse(page);
          await name.fill("Wendy");
          await world(page, (w) => {
            w.api.duplicateFailure = null;
            w.api.readFailure = null;
          });
          await create(page).click();
          await already(page).waitFor();
          expect(await world(page, (w) => w.api.duplicated.length)).toBe(1);
          expect(await world(page, (w) => w.api.agents.length)).toBe(3);
          expect(await hired(page)).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("nom refusé puis libéré (agent renommé) : il redevient utilisable à la relecture", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await world(page, (w) => {
            w.api.agents.push({
              ...w.api.agents[0]!,
              id: "autre",
              name: "Xavier",
              profileId: null,
            });
          });
          await create(page).click();
          await page.getByText("Ce nom est déjà pris.").waitFor();
          await page.evaluate(() => {
            const { api, session } = (window as unknown as { __WORLD__: World }).__WORLD__;
            api.agents.find((agent) => agent.id === "autre")!.name = "Yann";
            return session.refresh();
          });
          await page.getByText("Ce nom est déjà pris.").waitFor({ state: "detached" });
          expect(await name.getAttribute("aria-invalid")).toBe("false");
          expect(await create(page).isDisabled()).toBe(false);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("outil retiré pendant la saisie : message clair, sélection réduite, nouvel envoi accepté", async () => {
        const page = await open(width, height);
        try {
          await duplicate(page);
          // Un choix de l'utilisateur : la sélection part alors avec la demande.
          const veille = page.getByRole("switch", { name: "Veille" });
          await veille.click();
          await veille.click();
          await page.evaluate(() => {
            const { api, tools } = (window as unknown as { __WORLD__: World }).__WORLD__;
            api.companyToolIds = ["web"];
            return tools.remove("docs");
          });
          await create(page).click();
          const alert = page
            .getByRole("alert")
            .filter({ hasText: "Les outils disponibles ont changé" });
          await alert.waitFor();
          expect(await alert.textContent()).not.toContain("docs");
          await page.getByRole("switch", { name: "Documentation" }).waitFor({ state: "detached" });
          await create(page).click();
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(await world(page, (w) => w.api.duplicated.at(-1)?.request.toolAccess)).toEqual({
            mode: "explicit",
            toolIds: ["web"],
          });
        } finally {
          await page.close();
        }
      }, 60_000);

      it("« Mes agents » : la carte embauchée propose « Dupliquer », sa copie n'ajoute aucune carte", async () => {
        const page = await open(width, height, "?custom&modal");
        try {
          // Aléa à 0 : le premier prénom libre. « Adèle » est pris par un profil pas encore lu à
          // l'ouverture : l'étape doit attendre cette lecture avant de proposer un prénom.
          await page.evaluate(() => (Math.random = () => 0));
          const rose = await duplicate(page);
          await page.waitForFunction(() =>
            Array.from(document.querySelectorAll("input")).some(
              (i) => i.required && i.value !== "",
            ),
          );
          expect(await rose.inputValue()).toBe("Aïcha");
          await rose.press("Escape");
          const mine = page.getByRole("region", { name: "Mes agents" });
          await mine.getByRole("button", { name: "Dupliquer Tom" }).waitFor();
          expect(await mine.getByRole("button", { name: /^Dupliquer / }).count()).toBe(1);
          expect(
            await mine.getByRole("button", { name: "Embaucher Tom" }).getAttribute("aria-disabled"),
          ).toBe("true");
          const cards = await page.getByRole("article").count();
          expect((await violations(page)).violations).toEqual([]);
          await mine.getByRole("button", { name: "Dupliquer Tom" }).click();
          await page.getByRole("heading", { name: "Dupliquer Tom" }).waitFor();
          const name = page.getByRole("textbox", { name: "Nom" });
          await name.fill("adele");
          await page.getByText("Ce nom est déjà pris.").waitFor();
          await name.fill("Wendy");
          await create(page).click();
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(
            await world(page, (w) => {
              const copy = w.api.agents.at(-1)!;
              return [copy.name, copy.role, copy.profileId];
            }),
          ).toEqual(["Wendy", "Relecteur maison", null]);
          expect(await world(page, (w) => w.api.duplicated[0]!)).toMatchObject({ sourceId: "tom" });
          // L'application ferme la fenêtre après la création : on la rouvre sur la boutique.
          await page.getByRole("button", { name: /Fermer/ }).click();
          await page.getByRole("button", { name: "Ouvrir la boutique" }).click();
          await mine.getByRole("button", { name: "Dupliquer Tom" }).waitFor();
          expect(await page.getByRole("article").count()).toBe(cards);
          expect(await page.getByRole("button", { name: "Dupliquer Wendy" }).count()).toBe(0);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("validation : les réglages copiés sont ceux de la source à ce moment-là, dans le bureau et avec les outils choisis", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await page.getByText("Annexe", { exact: true }).click();
          // La source change côté serveur, sans que le navigateur ait relu.
          await world(page, (w) => {
            // Un nouvel objet : celui que l'étape a vu à l'ouverture ne change pas.
            w.api.agents[0] = {
              ...w.api.agents[0]!,
              role: "Architecte",
              systemPrompt: "Salut {{nom}} !",
              model: "haiku",
            };
          });
          await create(page).click();
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(await hired(page)).toEqual([{ name: "Xavier", officeId: "b" }]);
          expect(
            await world(page, (w) => {
              const copy = w.api.agents.at(-1)!;
              return [copy.officeId, copy.role, copy.systemPrompt, copy.model, copy.toolAccess];
            }),
          ).toEqual([
            "b",
            "Architecte",
            "Salut {{nom}} !",
            "haiku",
            { mode: "explicit", toolIds: ["web"] },
          ]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("échec serveur : nom, couleur, bureau, modèle et outils saisis sont conservés", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          const checkedColor = page
            .getByRole("group", { name: "Couleur" })
            .locator("input:checked");
          const studio = page.getByRole("radio", { name: /Studio/ });
          const annexe = page.getByRole("radio", { name: /Annexe/ });
          const haiku = page.getByRole("radio", { name: /^Haiku/ });
          const veille = page.getByRole("switch", { name: "Veille" });
          await name.fill("Xavier");
          // Au clavier : le bouton collant des petits écrans peut recouvrir un choix.
          const color = await pickOtherColor(page);
          await page.getByText("Annexe", { exact: true }).click();
          await haiku.press("Space");
          await veille.press("Space");
          expect(await veille.isChecked()).toBe(false);
          await world(page, (w) => {
            w.api.duplicateFailure = { kind: "unavailable" };
          });
          await create(page).click();
          await page
            .getByRole("alert")
            .filter({ hasText: "La copie n'a pas pu être créée." })
            .waitFor();
          expect(await name.inputValue()).toBe("Xavier");
          expect(await checkedColor.inputValue()).toBe(color);
          expect(await annexe.isChecked()).toBe(true);
          expect(await studio.isChecked()).toBe(false);
          expect(await haiku.isChecked()).toBe(true);
          expect(await veille.isChecked()).toBe(false);
          expect(await create(page).isDisabled()).toBe(false);
          // Nouvel essai : ce qui part est bien ce qui est affiché.
          await world(page, (w) => {
            w.api.duplicateFailure = null;
          });
          await create(page).click();
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(await world(page, (w) => w.api.duplicated.at(-1)!.request)).toEqual({
            officeId: "b",
            name: "Xavier",
            color,
            model: "haiku",
            toolAccess: { mode: "explicit", toolIds: [] },
          });
        } finally {
          await page.close();
        }
      }, 60_000);

      it("nom pris entre l'ouverture et la validation : le serveur refuse, la saisie reste", async () => {
        const page = await open(width, height);
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          const color = await pickOtherColor(page);
          // Un autre onglet crée « Xavier » ; le nôtre ne le sait pas encore.
          await world(page, (w) => {
            w.api.agents.push({
              ...w.api.agents[0]!,
              id: "autre",
              name: "XAVIER",
              profileId: null,
            });
          });
          expect(await create(page).isDisabled()).toBe(false);
          await create(page).click();
          await page.getByText("Ce nom est déjà pris.").waitFor();
          expect(await name.inputValue()).toBe("Xavier");
          expect(await name.getAttribute("aria-invalid")).toBe("true");
          expect(await name.evaluate((el) => el === document.activeElement)).toBe(true);
          expect(
            await page
              .getByRole("group", { name: "Couleur" })
              .locator("input:checked")
              .inputValue(),
          ).toBe(color);
          expect(await create(page).isDisabled()).toBe(true);
          expect(await world(page, (w) => w.api.agents.length)).toBe(3);
          expect(await hired(page)).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("double clic sur le bouton, puis Échap pendant l'envoi : une seule copie, l'étape reste", async () => {
        const page = await open(width, height, "?hold");
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          await create(page).dblclick();
          await page.getByRole("button", { name: "Création en cours…" }).waitFor();
          expect(await page.getByRole("button", { name: "Boutique" }).isDisabled()).toBe(true);
          expect(await name.isDisabled()).toBe(true);
          // Le clavier est dans l'étape (le double clic a pu rendre le focus à la page).
          await page.locator('form [role="alert"]').focus();
          await page.keyboard.press("Escape");
          expect(await page.getByRole("heading", { name: "Dupliquer Rose" }).count()).toBe(1);
          await world(page, (w) => w.release());
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(await world(page, (w) => w.api.duplicated.length)).toBe(1);
          expect(await world(page, (w) => w.api.agents.length)).toBe(3);
          expect(await hired(page)).toEqual([{ name: "Xavier", officeId: "a" }]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("fermer la fenêtre : rien n'est créé, aucun nom n'est réservé ; Échap ne ferme que l'étape", async () => {
        const page = await open(width, height, "?modal");
        try {
          await page.evaluate(() => (Math.random = () => 0));
          const name = await duplicate(page);
          const proposed = await name.inputValue();
          await name.press("Escape");
          const dialog = page.getByRole("dialog", { name: "Boutique d'agents" });
          expect(await dialog.count()).toBe(1);
          await duplicate(page);
          await dialog.getByRole("button", { name: /Fermer/ }).click();
          await dialog.waitFor({ state: "detached" });
          await page.getByRole("button", { name: "Ouvrir la boutique" }).click();
          expect(await (await duplicate(page)).inputValue()).toBe(proposed);
          expect(await world(page, (w) => w.api.duplicated.length)).toBe(0);
          expect(await world(page, (w) => w.api.agents.length)).toBe(2);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("plus aucun prénom : champ vide, invitation à saisir, création impossible jusque-là", async () => {
        const page = await open(width, height);
        try {
          await page.evaluate(
            (names) => {
              const { api, session } = (window as unknown as { __WORLD__: World }).__WORLD__;
              for (const [index, taken] of names.entries()) {
                api.agents.push({
                  ...api.agents[0]!,
                  id: `n${index}`,
                  name: taken,
                  profileId: null,
                });
              }
              return session.refresh();
            },
            [...AGENT_FIRST_NAMES],
          );
          const name = await duplicate(page);
          await page.getByText("Plus de prénom à proposer : saisissez-en un.").waitFor();
          expect(await name.inputValue()).toBe("");
          expect(await name.getAttribute("aria-invalid")).toBe("false");
          expect(await create(page).isDisabled()).toBe(true);
          expect(await create(page).textContent()).toContain("Créer la copie");
          await name.fill("Xavier");
          // Le bureau « Studio » est désormais plein : « Annexe » est choisi à sa place.
          expect(await create(page).isDisabled()).toBe(false);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("tous les bureaux complets : message de l'embauche, bureaux grisés, création impossible", async () => {
        const page = await open(width, height);
        try {
          await page.evaluate(() => {
            const { api, session } = (window as unknown as { __WORLD__: World }).__WORLD__;
            const fill = (officeId: string, count: number) => {
              for (let i = 0; i < count; i += 1) {
                api.agents.push({
                  ...api.agents[0]!,
                  id: `${officeId}${i}`,
                  name: `${officeId}${i}`,
                  officeId,
                  profileId: null,
                });
              }
            };
            fill("a", 3);
            fill("b", 3);
            return session.refresh();
          });
          const name = await duplicate(page);
          await name.fill("Xavier");
          await page
            .getByText(
              "Aucun bureau n'a de poste libre : ouvrez un nouveau bureau pour accueillir Xavier.",
            )
            .waitFor();
          for (const office of [/Studio/, /Annexe/, /Placard/]) {
            expect(await page.getByRole("radio", { name: office }).isDisabled()).toBe(true);
          }
          expect(await create(page).isDisabled()).toBe(true);
          await page.getByRole("button", { name: "Ouvrir un nouveau bureau" }).waitFor();
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("aucun bureau : seul « Ouvrir un nouveau bureau » est proposé, création désactivée", async () => {
        const page = await open(width, height, "?nooffice");
        try {
          const name = await duplicate(page);
          await name.fill("Xavier");
          const group = page.getByRole("group", { name: "Bureau de Xavier" });
          await group.getByRole("button", { name: "Ouvrir un nouveau bureau" }).waitFor();
          expect(await group.getByRole("radio").count()).toBe(0);
          expect(await create(page).isDisabled()).toBe(true);
          expect((await violations(page)).violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("au clavier seul : ouvrir, nommer, choisir couleur et bureau, créer ; rien ne déborde", async () => {
        const page = await open(width, height);
        try {
          const focused = () =>
            page.evaluate(() => {
              const el = document.activeElement as HTMLInputElement;
              return [
                el.getAttribute("aria-label") ??
                  el.labels?.[0]?.textContent ??
                  el.textContent ??
                  "",
                el.type ?? "",
              ];
            });
          const tabTo = async (wanted: (label: string, type: string) => boolean) => {
            for (let i = 0; i < 60; i += 1) {
              await page.keyboard.press("Tab");
              const [label, type] = await focused();
              if (wanted(label!, type!)) return;
            }
            throw new Error("élément inatteignable au clavier");
          };
          // Le bouton bloqué reste atteignable, et sa raison est décrite.
          await tabTo((label) => label === "Dupliquer Ada");
          await page.keyboard.press("Enter");
          expect(await page.getByRole("heading", { name: "Dupliquer Ada" }).count()).toBe(0);
          await page.goto(origin);
          await page.getByRole("button", { name: "Dupliquer Rose" }).waitFor();
          await tabTo((label) => label === "Dupliquer Rose");
          await page.keyboard.press("Enter");
          await page.getByRole("heading", { name: "Dupliquer Rose" }).waitFor();
          await tabTo((_label, type) => type === "text");
          await page.keyboard.press("ControlOrMeta+a");
          await page.keyboard.type("Xavier");
          await tabTo((_label, type) => type === "radio");
          const first = await page.locator("input[type=radio]:focus").inputValue();
          await page.keyboard.press("ArrowRight");
          const color = await page.locator("input[type=radio]:focus").inputValue();
          expect(color).not.toBe(first);
          await tabTo((label) => label.startsWith("Studio"));
          await page.keyboard.press("ArrowDown");
          expect(await page.getByRole("radio", { name: /Annexe/ }).isChecked()).toBe(true);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow).toBeLessThanOrEqual(0);
          await tabTo((label) => label.includes("Créer Xavier"));
          await page.keyboard.press("Enter");
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
          expect(await hired(page)).toEqual([{ name: "Xavier", officeId: "b" }]);
          expect(await world(page, (w) => w.api.duplicated[0]!.request.color)).toBe(color);
          expect(await world(page, (w) => w.api.agents.at(-1)!.appearance.color)).toBe(color);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("l'embauche est inchangée", async () => {
        const page = await open(width, height);
        try {
          await page
            .getByRole("button", { name: /^Embaucher (?!Rose)/ })
            .filter({ hasNot: page.locator("[aria-disabled]") })
            .first()
            .waitFor();
          const free = page
            .locator('button[aria-label^="Embaucher "]:not([aria-disabled])')
            .first();
          await free.click();
          await page.getByRole("heading", { name: /^Où va travailler/ }).waitFor();
          expect(await page.getByRole("textbox", { name: "Nom" }).count()).toBe(0);
          expect((await violations(page)).violations).toEqual([]);
          await page.getByRole("button", { name: /^Embaucher .* (dans|·) / }).click();
          await page.waitForFunction(
            () => (window as unknown as { __HIRED__: unknown[] }).__HIRED__.length > 0,
          );
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
