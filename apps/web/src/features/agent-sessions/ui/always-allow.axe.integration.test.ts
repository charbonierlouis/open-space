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
 * « Toujours autoriser » dans la fenêtre de demande (#207), dans un VRAI Chromium avec le vrai composant
 * et le vrai CSS : axe-core (WCAG A/AA) en 1280 et 390 px, bouton atteint et activé au clavier seul,
 * résultat annoncé (`role="status"`), échec : la fenêtre reste ouverte et l'erreur est en `role="alert"`.
 * Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const require = createRequire(import.meta.url);

const HARNESS = `
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { PermissionsLayer } from "@/features/agent-sessions/ui/permissions-layer";
const scenario = window.__SCENARIO__;
window.__ANSWERS__ = [];
window.__GRANTS__ = [];
const request = {
  requestId: "r1", agentId: "ada", taskId: "t1", toolUseId: "u1",
  ...(scenario.skill
    ? { tool: "Skill", title: "Lancer la skill jira-ticket-analysis", input: { skill: "jira-ticket-analysis" } }
    : { tool: "mcp__atlassian__getJiraIssue", title: "Lire le ticket PROJ-1", input: { issueKey: "PROJ-1" } }),
  truncated: false, expiresAt: Date.now() + 10 * 60 * 1000,
};
const who = { name: "Ada", role: "Développeuse", officeName: "Bureau", initial: "A", color: "#4F46E5" };
const offer = scenario.skill ? {
  kind: "skill", skill: "jira-ticket-analysis", scope: "Skill jira-ticket-analysis",
  buttonLabel: "Toujours autoriser",
  announcement: "Skill jira-ticket-analysis réglée sur Automatique",
  hint: "« Skill jira-ticket-analysis » passera sur Automatique pour Ada.",
} : scenario.connector ? {
  kind: "connector", server: "atlassian", scope: "Connecteur atlassian",
  buttonLabel: "Autoriser pour cette tâche",
  announcement: "Connecteur atlassian autorisé pour cette tâche",
  hint: "« Connecteur atlassian » sera autorisé sans redemander jusqu'à la fin de cette tâche. Rien n'est enregistré pour Ada.",
} : {
  kind: "capability", capability: "commands", scope: "Lancer des commandes",
  buttonLabel: "Toujours autoriser",
  announcement: "Lancer des commandes passé en Automatique pour Ada. Demande autorisée.",
  hint: "Passe « Lancer des commandes » en Automatique pour Ada, sans autre demande.",
};
function App() {
  const ref = useRef(null);
  const [permissions, setPermissions] = useState([request]);
  window.__DROP__ = () => setPermissions([]);
  return (
    <main className="p-6">
      <h1 ref={ref} tabIndex={-1} className="text-2xl font-bold">Open Space</h1>
      <button type="button" id="tasks">Tâches</button>
      <PermissionsLayer
        blocked={false}
        permissions={permissions}
        answerPermission={(id, answer) => { window.__ANSWERS__.push([id, answer]); return true; }}
        requesterOf={() => who}
        renderAvatar={() => <span aria-hidden="true">A</span>}
        fallbackFocusRef={ref}
        alwaysAllowOffer={() => offer}
        alwaysAllow={async (agentId, tool, skill) => {
          window.__GRANTS__.push(skill === undefined ? [agentId, tool] : [agentId, tool, skill]);
          if (scenario.slow) await new Promise((resolve) => { window.__RELEASE__ = resolve; });
          if (scenario.race) { window.__DROP__(); await new Promise((resolve) => setTimeout(resolve, 50)); }
          return scenario.fail ? { ok: false, message: "Le serveur est injoignable" } : { ok: true };
        }}
      />
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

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
    "features/agent-sessions/ui/permissions-layer.tsx",
    "features/agent-sessions/ui/permission-request-body.tsx",
    "features/agent-sessions/ui/permission-status.tsx",
    "shared/ui/modal-window.tsx",
    "shared/ui/icons.tsx",
    "shared/ui/focus-ring.ts",

    "shared/ui/button.ts",
    "shared/ui/surface.ts",
  ];
  const sources = await Promise.all(files.map((file) => readFile(path.join(SRC, file), "utf8")));
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("« Toujours autoriser » : axe-core et clavier — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let bundle = "";
  let css = "";
  let axeSource = "";
  let scenario: {
    fail?: boolean;
    slow?: boolean;
    race?: boolean;
    connector?: boolean;
    skill?: boolean;
  };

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

  const open = async (
    width: number,
    height: number,
    options: typeof scenario = {},
  ): Promise<Page> => {
    scenario = options;
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(origin);
    await page
      .getByRole("button", { name: /Voir|demande en attente/ })
      .first()
      .click();
    await page
      .getByRole("button", {
        name: options.connector ? "Autoriser pour cette tâche" : "Toujours autoriser",
      })
      .waitFor();
    return page;
  };

  const violations = async (page: Page) => {
    await page.addScriptTag({ content: axeSource });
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

  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    describe(`${width} px`, () => {
      it("fenêtre de demande avec « Toujours autoriser » : aucune violation axe, indication reliée au bouton", async () => {
        const page = await open(width, height);
        try {
          const button = page.getByRole("button", { name: "Toujours autoriser" });
          expect(await button.getAttribute("aria-describedby")).toBe("always-allow-hint");
          expect(await violations(page)).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("au clavier seul : Tab atteint le bouton, Entrée enregistre puis autorise, résultat annoncé", async () => {
        const page = await open(width, height);
        try {
          let reached = false;
          for (let i = 0; i < 15 && !reached; i += 1) {
            await page.keyboard.press("Tab");
            reached = await page.evaluate(
              () => document.activeElement?.textContent?.trim() === "Toujours autoriser",
            );
          }
          expect(reached).toBe(true);
          await page.keyboard.press("Enter");
          await page.getByRole("status").filter({ hasText: "passé en Automatique" }).waitFor();
          const grants = await page.evaluate(
            () => (window as never as { __GRANTS__: unknown[] }).__GRANTS__,
          );
          const answers = await page.evaluate(
            () => (window as never as { __ANSWERS__: unknown[][] }).__ANSWERS__,
          );
          expect(grants).toEqual([["ada", "mcp__atlassian__getJiraIssue"]]);
          expect(answers).toHaveLength(1);
          expect(answers[0]?.[0]).toBe("r1");
          expect(answers[0]?.[1]).toMatchObject({ allow: true, alwaysAllow: true });
        } finally {
          await page.close();
        }
      }, 60_000);

      it("demande de skill : au clavier, Entrée enregistre la skill puis autorise, annonce « Skill … réglée sur Automatique », aucune violation", async () => {
        const page = await open(width, height, { skill: true });
        try {
          expect(await violations(page)).toEqual([]);
          let reached = false;
          for (let i = 0; i < 15 && !reached; i += 1) {
            await page.keyboard.press("Tab");
            reached = await page.evaluate(
              () => document.activeElement?.textContent?.trim() === "Toujours autoriser",
            );
          }
          expect(reached).toBe(true);
          await page.keyboard.press("Enter");
          await page
            .getByRole("status")
            .filter({ hasText: "Skill jira-ticket-analysis réglée sur Automatique" })
            .waitFor();
          expect(
            await page.evaluate(() => (window as never as { __GRANTS__: unknown[] }).__GRANTS__),
          ).toEqual([["ada", "Skill", "jira-ticket-analysis"]]);
          expect(
            await page.evaluate(
              () => (window as never as { __ANSWERS__: unknown[][] }).__ANSWERS__[0]?.[1],
            ),
          ).toMatchObject({ allow: true, alwaysAllow: true });
        } finally {
          await page.close();
        }
      }, 60_000);

      it("échec de l'enregistrement : fenêtre ouverte, erreur en role=alert, aucune réponse envoyée, aucune violation", async () => {
        const page = await open(width, height, { fail: true });
        try {
          await page.getByRole("button", { name: "Toujours autoriser" }).click();
          await page.getByRole("alert").filter({ hasText: "injoignable" }).waitFor();
          expect(
            await page.getByRole("button", { name: "Autoriser", exact: true }).isVisible(),
          ).toBe(true);
          const answers = await page.evaluate(
            () => (window as never as { __ANSWERS__: unknown[] }).__ANSWERS__,
          );
          expect(answers).toEqual([]);
          // L'échec n'est annoncé qu'une fois : l'alerte, pas aussi la région de statut.
          expect(await page.getByRole("status").filter({ hasText: "injoignable" }).count()).toBe(0);
          expect(await violations(page)).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("pendant l'enregistrement, Autoriser et Refuser sont désactivés (pas de réponse en course)", async () => {
        const page = await open(width, height, { slow: true });
        try {
          await page.getByRole("button", { name: "Toujours autoriser" }).click();
          const allow = page.getByRole("button", { name: "Autoriser", exact: true });
          const refuse = page.getByRole("button", { name: "Refuser" });
          await page.getByRole("button", { name: "Enregistrement…" }).waitFor();
          expect(await allow.isDisabled()).toBe(true);
          expect(await refuse.isDisabled()).toBe(true);
          await page.evaluate(() => (window as never as { __RELEASE__: () => void }).__RELEASE__());
          await page.getByRole("status").filter({ hasText: "passé en Automatique" }).waitFor();
        } finally {
          await page.close();
        }
      }, 60_000);

      it("la demande disparaît pendant l'enregistrement : aucune réponse, le droit est dit enregistré", async () => {
        const page = await open(width, height, { race: true });
        try {
          await page.getByRole("button", { name: "Toujours autoriser" }).click();
          await page
            .getByRole("status")
            .filter({ hasText: "la demande n'attendait plus" })
            .waitFor();
          const answers = await page.evaluate(
            () => (window as never as { __ANSWERS__: unknown[] }).__ANSWERS__,
          );
          expect(answers).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);

      it("connecteur : le bouton dit « Autoriser pour cette tâche », l'annonce le confirme, aucune violation", async () => {
        const page = await open(width, height, { connector: true });
        try {
          const button = page.getByRole("button", { name: "Autoriser pour cette tâche" });
          await button.waitFor();
          expect(await violations(page)).toEqual([]);
          await button.click();
          await page
            .getByRole("status")
            .filter({ hasText: "Connecteur atlassian autorisé pour cette tâche" })
            .waitFor();
        } finally {
          await page.close();
        }
      }, 60_000);
    });
  }
});
