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
 * Consignes de bureau (#445) : parcours clavier, focus et audit axe-core de « Mes bureaux » et du
 * rappel de la fiche agent, dans un VRAI Chromium, avec les vrais composants et le vrai CSS, en 1280
 * et 390 px. La session (provider), les routines et la salle de pause sont doublées ; les règles
 * des consignes restent celles du domaine. Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE) ;
 * avec OPEN_SPACE_SCREENSHOT_DIR, une capture par écran.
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
import * as domain from "@/features/organisation/domain/office-guideline";
let state = { status: "ready", ...window.__SCENARIO__ };
let saved = state.offices;
let seq = 0;
const listeners = new Set();
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const set = (next) => { state = next; for (const listener of [...listeners]) listener(); };
window.__CALLS__ = 0;
// « loading » garde les bureaux, « unavailable » les vide ; « ready » les retrouve.
window.__SET_STATUS__ = (status) => {
  if (state.offices.length > 0) saved = state.offices;
  set({ ...state, status, offices: status === "unavailable" ? [] : saved });
};
window.__REWRITE_GUIDELINE__ = (id, text) => set({ ...state, offices: state.offices.map((o) => ({ ...o, guidelines: o.guidelines.map((g) => (g.id === id ? { id, text } : g)) })) });
window.__REMOVE_OFFICE__ = (id) => set({ ...state, offices: state.offices.filter((o) => o.id !== id) });
window.__REMOVE_GUIDELINE__ = (id) => set({ ...state, offices: state.offices.map((o) => ({ ...o, guidelines: o.guidelines.filter((g) => g.id !== id) })) });
async function write(officeId, change) {
  window.__CALLS__ += 1;
  if (window.__HOLD__) await new Promise((resolve) => { window.__RELEASE__ = resolve; });
  if (window.__FAIL__) return { ok: false, error: window.__FAIL__ };
  const changed = change(state.offices.find((o) => o.id === officeId));
  if (!changed.ok) return { ok: false, error: { kind: "rejected", code: changed.error.code, message: changed.error.message } };
  set({ ...state, offices: state.offices.map((o) => (o.id === officeId ? changed.value : o)) });
  return changed;
}
const actions = {
  focusOffice() {},
  reload() {},
  updateOffice: async () => ({ ok: true }),
  closeOffice: async () => ({ ok: true }),
  addOfficeGuideline: (id, text) => write(id, (o) => domain.addOfficeGuideline(o, { id: "n" + ++seq, text }, 1)),
  reviseOfficeGuideline: (id, gid, text) => write(id, (o) => domain.reviseOfficeGuideline(o, gid, text, 1)),
  removeOfficeGuideline: (id, gid) => write(id, (o) => domain.removeOfficeGuideline(o, gid, 1)),
};
export function useOrganisation() {
  const current = useSyncExternalStore(subscribe, () => state);
  return { status: current.status, offices: current.offices, agentsByOffice: current.agentsByOffice, ...actions };
}
`;

const STUBS: Record<string, string> = {
  "./organisation-provider": PROVIDER,
  "./use-routines": `export const useRoutines = () => ({ state: { status: "ready", routines: [] }, retry() {} });`,
  "./break-room-section": `export const BreakRoomSection = () => null;`,
};

const stubs: Plugin = {
  name: "doubles",
  setup(bundle) {
    bundle.onResolve(
      { filter: /^\.\/(organisation-provider|use-routines|break-room-section)$/ },
      (args) => ({ path: args.path, namespace: "double" }),
    );
    bundle.onLoad({ filter: /.*/, namespace: "double" }, (args) => ({
      contents: STUBS[args.path] ?? "",
      loader: "js",
      resolveDir: WEB_ROOT,
    }));
  },
};

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ModalWindow } from "@/shared/ui/modal-window";
import { guardPanelAction, holdsPendingDraft } from "@/app/shell/open-panel";
import { OfficesWindow } from "@/features/organisation/ui/offices-window";
import { AgentOfficeGuidelines } from "@/features/organisation/ui/agent-office-guidelines";
const screen = new URLSearchParams(location.search).get("screen");
function App() {
  const [open, setOpen] = useState(true);
  const [heading, setHeading] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState("");
  if (screen === "sheet") {
    const agent = { id: "a1", name: "Lina", kind: "hired", officeId: new URLSearchParams(location.search).get("office") };
    return (
      <main><h1>Open Space</h1><h2>Lina</h2><p id="opened">{opened}</p>
        <AgentOfficeGuidelines agent={agent} offices={window.__SCENARIO__.offices} onOpenOffices={() => setOpened("offices")} />
      </main>
    );
  }
  return (
    <main>
      <h1>Open Space</h1>
      {open && (
        <ModalWindow wide title={heading?.title ?? "Mes bureaux"} subtitle={heading?.subtitle ?? "Vos bureaux."}
          closeBlockedReason={busy ? "Enregistrement en cours…" : undefined}
          onClose={() => {
            if (guardPanelAction("offices", { type: "close" }, holdsPendingDraft("offices", { team: false, offices: dirty })) === "warn") { setAttempt((n) => n + 1); return false; }
            setOpen(false);
          }}>
          <OfficesWindow onBuild={() => {}} onGoTo={() => {}} onBusyChange={setBusy} onHeadingChange={setHeading}
            onDirtyChange={setDirty} closeAttempt={attempt} />
        </ModalWindow>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const office = (id: string, name: string, texts: readonly string[], kind = "standard") => ({
  id,
  kind,
  name,
  workingDirectory: kind === "ceo" ? "" : "app",
  seats: 4,
  ambiance: "light_wood",
  slot: { x: 0, y: 0 },
  toolAccess: { mode: "inherit" },
  guidelines: texts.map((text, index) => ({ id: `${id}-g${index + 1}`, text })),
  createdAt: 1,
  updatedAt: 1,
});

const TDD = "Développement en TDD et DDD obligatoire.";
const COMMITS = "Rédiger les messages de commit en français.";
const scenario = (texts: readonly string[] = [TDD, COMMITS]) => ({
  offices: [
    office("dev", "Développement", texts),
    office("design", "Design", []),
    office("ceo", "Bureau du CEO", [], "ceo"),
  ],
  agentsByOffice: {},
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

describe.skipIf(!available)("consignes de bureau (#445) : Chromium réel", () => {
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
      const box = document.querySelector("[data-modal-scroll]") as HTMLElement;
      const small = [...box.querySelectorAll<HTMLElement>("button, textarea")]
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
    { width: 390, height: 844 },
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
          await page.screenshot({ path: path.join(screenshotDir, `c445-${name}-${width}.png`) });
        }
      };

      const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
      const field = (page: Page) => page.getByRole("textbox");
      const openView = async (page: Page, name = "Développement (2)") => {
        await button(page, `Consignes : ${name}`).click();
        await button(page, "← Mes bureaux").waitFor();
      };

      it("carte et état vide : entrée par bureau sauf le CEO, titre, retour au bouton", async () => {
        await withPage(scenario(), async (page) => {
          await button(page, "Consignes : Développement (2)").waitFor();
          expect(await page.getByRole("button", { name: /^Consignes :/ }).count()).toBe(2);
          await shot(page, "cartes");
          await openView(page, "Design");
          await page.getByRole("dialog", { name: "Consignes", exact: true }).waitFor();
          await page.getByText("Bureau « Design »").waitFor();
          await page.getByText("Aucune consigne pour ce bureau").waitFor();
          await page.getByText("Une tâche en cours garde les anciennes consignes.").waitFor();
          await shot(page, "vide");
          expect(await violations(page)).toEqual([]);
          await button(page, "← Mes bureaux").click();
          await expectFocus(page, "Consignes : Design");
          await page.getByRole("dialog", { name: "Mes bureaux" }).waitFor();
        });
      }, 60_000);

      it("ajout : focus, 501 caractères conservés et refusés, puis enregistrement", async () => {
        await withPage(scenario([]), async (page) => {
          await openView(page, "Développement");
          await button(page, "Ajouter une consigne").click();
          await expect
            .poll(() => field(page).evaluate((el) => el === document.activeElement))
            .toBe(true);
          await field(page).fill("a".repeat(501));
          await page.getByText("501 / 500 caractères").waitFor();
          await button(page, "Enregistrer").click();
          await expect
            .poll(() => page.getByRole("alert").allTextContents())
            .toContain("La consigne dépasse 500 caractères. Raccourcissez-la de 1 caractère.");
          expect((await field(page).inputValue()).length).toBe(501);
          expect(await field(page).getAttribute("aria-invalid")).toBe("true");
          await shot(page, "erreur");
          expect(await violations(page)).toEqual([]);
          await field(page).fill(`  ${TDD}  `);
          await page.getByText(`${TDD.length} / 500 caractères`).waitFor();
          await button(page, "Enregistrer").click();
          await page
            .getByText("Consigne ajoutée. Elle s'appliquera au prochain lancement.")
            .waitFor();
          await page.getByText("1 / 20 consigne, appliquée à chaque tâche").waitFor();
          await expectFocus(page, "Ajouter une consigne");
        });
      }, 60_000);

      it("modification et suppression : annuler, confirmer, focus sur la voisine", async () => {
        await withPage(scenario(), async (page) => {
          await openView(page);
          await page.getByText("2 / 20 consignes, appliquées dans cet ordre").waitFor();
          await shot(page, "liste");
          await button(page, "Modifier la consigne 1").click();
          await field(page).fill("Autre");
          await button(page, "Annuler").click();
          await page.getByText(TDD).waitFor();
          await expectFocus(page, "Modifier la consigne 1");
          await button(page, "Modifier la consigne 1").click();
          await field(page).fill("Nouveau texte");
          await button(page, "Enregistrer").click();
          await page.getByText("1. Nouveau texte").waitFor();
          await expectFocus(page, "Modifier la consigne 1");
          await button(page, "Supprimer la consigne 2").click();
          await page
            .getByText(
              "Supprimer cette consigne ? Elle ne s'appliquera plus aux prochains lancements.",
            )
            .waitFor();
          await shot(page, "confirmation");
          expect(await violations(page)).toEqual([]);
          await page.keyboard.press("Escape");
          await expectFocus(page, "Supprimer la consigne 2");
          await button(page, "Supprimer la consigne 2").click();
          await button(page, "Supprimer la consigne 2").click();
          await page.getByText("Consigne supprimée.").waitFor();
          expect(await page.getByText(COMMITS).count()).toBe(0);
          await expectFocus(page, "Modifier la consigne 1");
        });
      }, 60_000);

      it("Échap : ferme la saisie intacte, retient la saisie modifiée et la fenêtre", async () => {
        await withPage(scenario(), async (page) => {
          await openView(page);
          await button(page, "Ajouter une consigne").click();
          await page.keyboard.press("Escape");
          await expectFocus(page, "Ajouter une consigne");
          await button(page, "Ajouter une consigne").click();
          await field(page).fill("Brouillon");
          await page.keyboard.press("Escape");
          await page.getByText("Votre saisie n'est pas enregistrée").waitFor();
          expect(await field(page).inputValue()).toBe("Brouillon");
          await button(page, "Fermer").click();
          await button(page, "← Mes bureaux").click();
          expect(await field(page).inputValue()).toBe("Brouillon");
          await button(page, "Annuler").click();
          await page.keyboard.press("Escape");
          await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
        });
      }, 60_000);

      it("envoi : ni double envoi ni fermeture ; l'échec conserve la saisie", async () => {
        await withPage(scenario(), async (page) => {
          await openView(page);
          await button(page, "Ajouter une consigne").click();
          await field(page).fill("Brouillon");
          await page.evaluate(() => Object.assign(window, { __HOLD__: true }));
          await button(page, "Enregistrer").click();
          await button(page, "Enregistrement en cours…").waitFor();
          await button(page, "Enregistrement…").click({ force: true });
          await page.keyboard.press("Escape");
          expect(await page.getByRole("dialog").count()).toBe(1);
          expect(
            await page.evaluate(() => (window as unknown as { __CALLS__: number }).__CALLS__),
          ).toBe(1);
          await page.evaluate(() => {
            const w = window as unknown as { __FAIL__: unknown; __RELEASE__: () => void };
            w.__FAIL__ = { kind: "unavailable" };
            w.__RELEASE__();
          });
          await page
            .getByText(
              "Enregistrement non confirmé. Votre texte est conservé : vérifiez la liste avant de réessayer.",
            )
            .waitFor();
          expect(await field(page).inputValue()).toBe("Brouillon");
          await page.evaluate(() => Object.assign(window, { __HOLD__: false }));
          await button(page, "Annuler").click();
          await button(page, "Supprimer la consigne 1").click();
          await button(page, "Supprimer la consigne 1").click();
          await page.getByText("La consigne n'a pas été supprimée. Réessayez.").waitFor();
          await page.getByText(TDD).waitFor();
        });
      }, 60_000);

      it("consigne ou bureau disparus : saisie gardée, puis retour à la liste annoncé", async () => {
        await withPage(scenario(), async (page) => {
          await openView(page);
          await button(page, "Modifier la consigne 1").click();
          await field(page).fill("Ma réécriture");
          await page.evaluate(() =>
            (
              window as unknown as { __REMOVE_GUIDELINE__: (id: string) => void }
            ).__REMOVE_GUIDELINE__("dev-g1"),
          );
          await page.getByText("supprimée ailleurs").waitFor();
          expect(await field(page).inputValue()).toBe("Ma réécriture");
          await expect
            .poll(() => field(page).evaluate((el) => el === document.activeElement))
            .toBe(true);
          await page.evaluate(() =>
            (window as unknown as { __REMOVE_OFFICE__: (id: string) => void }).__REMOVE_OFFICE__(
              "dev",
            ),
          );
          await page.getByText("Le bureau « Développement » n'existe plus").waitFor();
          await page.getByRole("dialog", { name: "Mes bureaux" }).waitFor();
          await expectFocus(page, "Ouvrir un bureau");
        });
      }, 60_000);

      it("20 consignes longues : limite dite, sans débordement, cibles de 44 px", async () => {
        const long = `Une ligne\nUne autre ${"x".repeat(450)}`;
        await withPage(scenario(Array.from({ length: 20 }, () => long)), async (page) => {
          await openView(page, "Développement (20)");
          await page.getByText("Limite de 20 consignes atteinte.").waitFor();
          expect(await button(page, "Ajouter une consigne").getAttribute("aria-disabled")).toBe(
            "true",
          );
          await button(page, "Ajouter une consigne").click({ force: true });
          expect(await field(page).count()).toBe(0);
          expect(await layout(page)).toEqual({ small: [], overflow: false });
          await shot(page, "limite");
          expect(await violations(page)).toEqual([]);
        });
      }, 60_000);

      const setStatus = (page: Page, status: string) =>
        page.evaluate(
          (next) =>
            (window as unknown as { __SET_STATUS__: (s: string) => void }).__SET_STATUS__(next),
          status,
        );

      for (const passage of ["loading", "unavailable"]) {
        it(`ready, ${passage}, ready : saisie et garde de fermeture conservées`, async () => {
          await withPage(scenario(), async (page) => {
            await openView(page);
            await button(page, "Ajouter une consigne").click();
            await field(page).fill("Brouillon");
            await setStatus(page, passage);
            await page
              .getByText(
                passage === "loading" ? "Chargement des bureaux…" : "Données indisponibles",
              )
              .first()
              .waitFor();
            await button(page, "Fermer").click();
            expect(await page.getByRole("dialog").count()).toBe(1);
            await setStatus(page, "ready");
            await expect.poll(() => field(page).inputValue()).toBe("Brouillon");
            expect(await page.getByText("n'existe plus").count()).toBe(0);
            await button(page, "Fermer").click();
            expect(await page.getByRole("dialog").count()).toBe(1);
          });
        }, 60_000);
      }

      it("saisie non enregistrée : l'avertissement est visible à chaque tentative", async () => {
        const many = Array.from({ length: 15 }, (_, index) => `Règle ${index + 1}`);
        await withPage(scenario(many), async (page) => {
          await openView(page, "Développement (15)");
          await button(page, "Ajouter une consigne").click();
          await field(page).fill("Brouillon");
          const warning = page.getByText("Votre saisie n'est pas enregistrée");
          const visible = () =>
            warning.evaluate((el) => {
              const box = el.closest("[data-modal-scroll]")?.getBoundingClientRect();
              const rect = el.getBoundingClientRect();
              return !!box && rect.height > 1 && rect.top >= box.top && rect.bottom <= box.bottom;
            });
          for (let attempt = 0; attempt < 2; attempt += 1) {
            await page.locator("[data-modal-scroll]").evaluate(
              // Au bas de la liste (saisie à l'écran), puis en haut (saisie hors écran).
              (el, bottom) => el.scrollTo(0, bottom ? el.scrollHeight : 0),
              attempt === 0,
            );
            await button(page, "Fermer").click();
            await warning.waitFor();
            await expect.poll(visible).toBe(true);
          }
          await shot(page, "non-enregistree");
          expect(await violations(page)).toEqual([]);
        });
      }, 60_000);

      it("consigne modifiée ailleurs : avertie sans perdre la saisie", async () => {
        await withPage(scenario(), async (page) => {
          await openView(page);
          await button(page, "Modifier la consigne 1").click();
          await field(page).fill("Ma version");
          await page.evaluate(() =>
            (
              window as unknown as { __REWRITE_GUIDELINE__: (id: string, text: string) => void }
            ).__REWRITE_GUIDELINE__("dev-g1", "La leur"),
          );
          await page
            .getByText(
              "Cette consigne a été modifiée ailleurs. Enregistrer remplacera sa nouvelle version.",
            )
            .waitFor();
          expect(await field(page).inputValue()).toBe("Ma version");
        });
      }, 60_000);

      it("erreur de saisie : encadré et icône", async () => {
        await withPage(scenario([]), async (page) => {
          await openView(page, "Développement");
          await button(page, "Ajouter une consigne").click();
          await button(page, "Enregistrer").click();
          const box = await page.getByRole("alert").evaluate((el) => ({
            border: getComputedStyle(el.parentElement as HTMLElement).borderTopWidth,
            icon: el.parentElement?.querySelector('[aria-hidden="true"]')?.textContent,
          }));
          expect(box).toEqual({ border: "1px", icon: "⚠" });
        });
      }, 60_000);

      it("fermeture du bureau : le sort des consignes est précisé", async () => {
        await withPage(scenario(), async (page) => {
          await button(page, "Fermer : Développement").click();
          await page.getByText("Ses 2 consignes seront supprimées avec lui.").waitFor();
        });
      }, 60_000);

      it("fiche agent : rappel en lecture seule et lien", async () => {
        await withPage(
          scenario(),
          async (page) => {
            await page.getByText("Consignes du bureau « Développement »").waitFor();
            await page
              .getByText(
                "Appliquées à toutes ses tâches. Elles passent avant ses consignes personnelles.",
              )
              .waitFor();
            expect(await page.getByRole("listitem").count()).toBe(2);
            await shot(page, "fiche");
            expect(await violations(page)).toEqual([]);
            await button(page, "Voir dans « Mes bureaux »").click();
            expect(await page.locator("#opened").textContent()).toBe("offices");
          },
          "?screen=sheet&office=dev",
        );
        await withPage(
          scenario(),
          async (page) => {
            await page.getByText("Ce bureau n'a pas encore de consigne.").waitFor();
          },
          "?screen=sheet&office=design",
        );
      }, 60_000);
    });
  }
});
