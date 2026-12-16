import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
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
 * Audit d'accessibilité (axe-core) de l'écran « Connecteurs » (#193), dans un VRAI Chromium, avec le
 * vrai CSS Tailwind et le vrai composant, en 1280 et 390 px. Les règles WCAG 2.0 / 2.1 / 2.2 A et AA
 * et les bonnes pratiques d'axe doivent passer, y compris le contraste, dans chaque état d'une ligne
 * (Connecter, en cours, Connecté, Échec, bridge non relié). Vérifie aussi les cibles de 44 px, la
 * région `role="status"` et le focus conservé sur la ligne. Ignoré sans navigateur (variable
 * OPEN_SPACE_BROWSER_EXECUTABLE) ; avec OPEN_SPACE_SCREENSHOT_DIR, une capture est écrite par écran.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const UI = path.join(SRC, "features/organisation/ui");
const require = createRequire(import.meta.url);

interface Scenario {
  bridgeLinked: boolean;
  bridgeVersion: number | null;
  /** Statut rapporté par le bridge pour Slack une fois « Connecter » cliqué ; `null` : aucun. */
  afterConnect: string | null;
  /** Connecteurs déjà ajoutés au départ, avec leur statut. */
  initial: { id: string; name: string; url: string; status: string; message?: string }[];
}

/** Page de l'essai : le vrai éditeur, le vrai cas d'usage, un bridge simulé. */
const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CompanyToolsEditor } from "@/features/organisation/ui/company-tools-editor";
import { AssistantVersionProvider } from "@/features/organisation/ui/assistant-restriction-context";
import { ConnectFeaturedConnector } from "@/features/organisation/application/connect-featured-connector";
import { connectOutcomeMessage } from "@/features/organisation/ui/company-tools-view";
import { addTool } from "@/features/organisation/domain/tool";
const scenario = window.__SCENARIO__;
const toRef = (s) => ({ id: s.id, kind: "connector", name: s.name, transport: "http", url: s.url });
function App() {
  const [tools, setTools] = useState(scenario.initial.map(toRef));
  const [reports, setReports] = useState(
    Object.fromEntries(scenario.initial.map((s) => [s.id, { toolId: s.id, status: s.status, message: s.message }])),
  );
  const onConnect = async (connector, existing) => {
    const connect = new ConnectFeaturedConnector(
      {
        add: async (draft) => {
          const added = addTool(tools, draft);
          if (!added.ok) return { ok: false, error: { kind: "unavailable" } };
          setTools((current) => [...current, added.value]);
          return added;
        },
      },
      {
        link: (tool) => {
          if (scenario.afterConnect) {
            setReports((current) => ({ ...current, [tool.id]: { toolId: tool.id, status: scenario.afterConnect } }));
          }
          return true;
        },
      },
    );
    return connectOutcomeMessage(await connect.execute(connector, existing));
  };
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Réglages</h1>
      <h2 className="text-xl font-bold">Outils de l'entreprise</h2>
      <AssistantVersionProvider version={scenario.bridgeVersion}>
        <CompanyToolsEditor
          tools={tools}
          links={{ bridgeLinked: scenario.bridgeLinked, reports }}
          onConnect={onConnect}
          onAdd={async () => null}
          onRemove={async () => null}
          confirmRemoval
        />
      </AssistantVersionProvider>
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Feuille Tailwind du vrai `globals.css`, limitée aux classes des sources de la section. */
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
      path.join(UI, "company-tools-editor.tsx"),
      path.join(UI, "tool-switch.tsx"),
      path.join(UI, "tool-form-parts.tsx"),
      path.join(UI, "connector-form-panel.tsx"),
      path.join(SRC, "shared/ui/icons.tsx"),
      path.join(SRC, "shared/ui/focus-ring.ts"),
    ].map((file) => readFile(file, "utf8")),
  );
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("écran Connecteurs : axe-core — Chromium réel", () => {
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
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Space</title><style>${css}</style></head><body class="bg-white text-[#1C1B22]"><div id="root"></div><script>window.__SCENARIO__ = ${JSON.stringify(scenario).replaceAll("<", "\\u003c")};</script><script>${bundle.replaceAll("</script", "<\\/script")}</script></body></html>`,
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

  const open = async (next: Scenario, width: number, height: number) => {
    scenario = next;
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
      await page.screenshot({
        path: path.join(screenshotDir, `connecteurs193-${name}-${width}.png`),
      });
    }
  };

  const SLACK = (status: string, message?: string) => ({
    id: "slack",
    name: "Slack",
    url: "https://mcp.slack.com/mcp",
    status,
    ...(message ? { message } : {}),
  });
  const base: Scenario = {
    bridgeLinked: true,
    bridgeVersion: 19,
    afterConnect: "awaiting_local_approval",
    initial: [],
  };

  const TAILLES = [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const { width, height } of TAILLES) {
    describe(`${width} px`, () => {
      it("liste : Slack, Jira, GitHub, GitLab dans l'ordre, « Connecter » de 44 px, aucune violation", async () => {
        const page = await open(base, width, height);
        try {
          const buttons = page.getByRole("button", { name: /^Connecter / });
          await buttons.first().waitFor();
          expect(await buttons.count()).toBe(4);
          const names = await page.locator("li p.font-bold").allTextContents();
          expect(names.slice(0, 4)).toEqual(["Slack", "Jira", "GitHub", "GitLab"]);
          for (const box of await buttons.evaluateAll((els) =>
            els.map((el) => el.getBoundingClientRect().height),
          )) {
            expect(box).toBeGreaterThanOrEqual(44);
          }
          expect(await page.getByText(/serveur MCP|transport/i).count()).toBe(0);
          await shot(page, "liste", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
          expect(audit.passes).toBeGreaterThan(5);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("clic sur « Connecter » : état annoncé en role=status, focus conservé, aucune violation", async () => {
        const page = await open(base, width, height);
        try {
          const button = page.getByRole("button", { name: "Connecter Slack" });
          await button.focus();
          await button.click();
          await page.getByRole("status").filter({ hasText: "Connexion en cours" }).waitFor();
          const current = page.getByRole("button", { name: /Connexion en cours/ });
          expect(await current.evaluate((el) => el === document.activeElement)).toBe(true);
          expect(await current.getAttribute("aria-disabled")).toBe("true");
          await shot(page, "en-cours", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("connecté : « Connecté » et « Retirer » de 44 px, aucune violation", async () => {
        const page = await open({ ...base, initial: [SLACK("linked")] }, width, height);
        try {
          await page.getByRole("status").filter({ hasText: "Connecté" }).waitFor();
          const remove = page.getByRole("button", { name: "Retirer Slack" });
          expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          await shot(page, "connecte", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("échec : phrase du bridge et « Réessayer », aucune violation", async () => {
        const page = await open(
          { ...base, initial: [SLACK("invalid", "Connexion refusée.")] },
          width,
          height,
        );
        try {
          await page
            .getByRole("status")
            .filter({ hasText: "Échec : Connexion refusée." })
            .waitFor();
          await page.getByRole("button", { name: "Réessayer Slack" }).waitFor();
          await shot(page, "echec", width);
          const audit = await violations(page);
          expect(audit.violations).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("bridge non relié, puis bridge ancien : message écrit, aucune violation", async () => {
        const offline = await open({ ...base, bridgeLinked: false }, width, height);
        try {
          await offline.getByText("Reliez d'abord votre ordinateur").first().waitFor();
          expect(await offline.getByRole("button", { name: /^Connecter / }).count()).toBe(0);
          expect((await violations(offline)).violations).toEqual([]);
        } finally {
          await offline.close();
        }
        const old = await open({ ...base, bridgeVersion: 18 }, width, height);
        try {
          await old.getByText("Mettez à jour l'assistant pour vous connecter").first().waitFor();
          expect(await old.getByRole("button", { name: /Mettre à jour/ }).count()).toBe(0);
          await shot(old, "bridge-ancien", width);
          expect((await violations(old)).violations).toEqual([]);
        } finally {
          await old.close();
        }
      }, 60_000);
    });
  }
});
