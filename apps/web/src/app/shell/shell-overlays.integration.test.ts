import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { compile } from "tailwindcss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Ce qui se superpose dans la coque (#383), dans un VRAI Chromium avec les vrais composants et le vrai
 * CSS : demande d'autorisation pendant que « Mon équipe » est ouverte, discussion avec le CEO à côté
 * des bandeaux et de la caméra. Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const WEB_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const require = createRequire(import.meta.url);

const HARNESS = `
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { PermissionsLayer } from "@/features/agent-sessions/ui/permissions-layer";
import { ModalWindow } from "@/shared/ui/modal-window";
import { BottomStack } from "@/app/shell/bottom-stack";
import { CEO_CHAT_POSITION } from "@/features/organisation/ui/ceo-chat-window";
const scenario = window.__SCENARIO__;
window.__ANSWERS__ = [];
window.__CLOSES__ = 0;
const request = {
  requestId: "r1", agentId: "ada", taskId: "t1", toolUseId: "u1",
  tool: "mcp__atlassian__getJiraIssue", title: "Lire le ticket PROJ-1", input: { issueKey: "PROJ-1" },
  truncated: false, expiresAt: Date.now() + 10 * 60 * 1000,
};
const who = { name: "Ada", role: "Développeuse", officeName: "Bureau", initial: "A", color: "#4F46E5" };
function Team() {
  const fallback = useRef(null);
  const [host, setHost] = useState(null);
  const [permissions, setPermissions] = useState(scenario.quiet ? [] : [request]);
  return (
    <main>
      <ModalWindow
        title="Mon équipe"
        subtitle="Vos agents, par bureau."
        wide
        banner={<div ref={setHost} tabIndex={-1} />}
        onClose={() => { window.__CLOSES__ += 1; return false; }}
      >
        <button type="button">Fiche</button>
      </ModalWindow>
      <PermissionsLayer
        blocked={false}
        host={host}
        permissions={permissions}
        answerPermission={(id, answer) => {
          window.__ANSWERS__.push([id, answer.allow]);
          setPermissions([]);
          return true;
        }}
        requesterOf={() => who}
        renderAvatar={() => <span aria-hidden="true">A</span>}
        fallbackFocusRef={fallback}
      />
    </main>
  );
}
function Overlays() {
  return (
    <main>
      <BottomStack
        chatOpen={scenario.chatOpen}
        notices={<div data-testid="notices" className="h-16 w-full bg-surface">Bandeau</div>}
        camera={<button type="button" data-testid="camera" className="size-11">C</button>}
      />
      {scenario.chatOpen && (
        <div data-testid="chat" className={CEO_CHAT_POSITION + " h-[20rem] bg-surface lg:bottom-[6.75rem]"} />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(scenario.view === "team" ? <Team /> : <Overlays />);
`;

const SOURCES = [
  "app/shell/bottom-stack.tsx",
  "features/agent-sessions/ui/permissions-layer.tsx",
  "features/agent-sessions/ui/permission-request-body.tsx",
  "features/agent-sessions/ui/permission-status.tsx",
  "features/organisation/ui/ceo-chat-window.tsx",
  "shared/ui/modal-window.tsx",
  "shared/ui/icons.tsx",
  "shared/ui/focus-ring.ts",
  "shared/ui/button.ts",
  "shared/ui/surface.ts",
];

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
  const sources = await Promise.all(SOURCES.map((file) => readFile(path.join(SRC, file), "utf8")));
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

type Scenario = { view: "team"; quiet?: boolean } | { view: "overlays"; chatOpen: boolean };

describe.skipIf(!available)("Superpositions de la coque — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  let bundle = "";
  let css = "";
  let axeSource = "";
  let scenario: Scenario = { view: "team" };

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

  const open = async (width: number, options: Scenario): Promise<Page> => {
    scenario = options;
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(5_000);
    await page.goto(origin);
    return page;
  };

  for (const width of [1280, 390, 320]) {
    it(`${width} px : la demande s'affiche dans « Mon équipe » et on y répond`, async () => {
      const page = await open(width, { view: "team" });
      try {
        const team = page.getByRole("dialog", { name: "Mon équipe" });
        await team.getByRole("status").filter({ hasText: "Ada lève la main" }).waitFor();
        await page.addScriptTag({ content: axeSource });
        const violations = await page.evaluate(async (tags) => {
          const axe = (
            window as unknown as {
              axe: { run: (c: Document, o: unknown) => Promise<{ violations: unknown[] }> };
            }
          ).axe;
          return (await axe.run(document, { runOnly: { type: "tag", values: tags } })).violations;
        }, RULE_TAGS);
        expect(violations).toEqual([]);
        await team.getByRole("button", { name: "Voir la demande" }).click();
        await page.getByRole("button", { name: "Autoriser", exact: true }).click();
        await page.getByRole("button", { name: "Autoriser", exact: true }).waitFor({
          state: "detached",
        });
        expect(
          await page.evaluate(() => (window as never as { __ANSWERS__: unknown }).__ANSWERS__),
        ).toEqual([["r1", true]]);
        // « Mon équipe » reste ouverte, et le focus y reste.
        expect(await team.isVisible()).toBe(true);
        expect(await page.evaluate(() => document.activeElement?.closest("dialog") !== null)).toBe(
          true,
        );
      } finally {
        await page.close();
      }
    }, 60_000);
  }

  it("« Plus tard » : la demande reste signalée dans « Mon équipe »", async () => {
    const page = await open(390, { view: "team" });
    try {
      const team = page.getByRole("dialog", { name: "Mon équipe" });
      await team.getByRole("button", { name: "Plus tard" }).click();
      await team.getByRole("button", { name: "1 demande en attente" }).waitFor();
    } finally {
      await page.close();
    }
  }, 60_000);

  it("fermeture retenue (fiche non enregistrée) : Fermer et Échap deux fois gardent la fenêtre", async () => {
    const page = await open(1280, { view: "team", quiet: true });
    try {
      const team = page.getByRole("dialog", { name: "Mon équipe" });
      await team.getByRole("button", { name: "Fermer" }).click();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => (window as never as { __CLOSES__: number }).__CLOSES__ >= 3);
      expect(await team.isVisible()).toBe(true);
    } finally {
      await page.close();
    }
  }, 60_000);

  for (const width of [1440, 1024, 768, 640]) {
    it(`${width} px : la discussion ne recouvre ni les bandeaux ni la caméra`, async () => {
      const page = await open(width, { view: "overlays", chatOpen: true });
      try {
        const chat = (await page.getByTestId("chat").boundingBox())!;
        for (const id of ["notices", "camera"]) {
          const box = (await page.getByTestId(id).boundingBox())!;
          expect(box.x + box.width).toBeLessThanOrEqual(chat.x);
          expect(box.x).toBeGreaterThanOrEqual(0);
        }
      } finally {
        await page.close();
      }
    }, 60_000);
  }

  it("discussion fermée : bandeaux et caméra restent au bord droit", async () => {
    const page = await open(1440, { view: "overlays", chatOpen: false });
    try {
      const camera = (await page.getByTestId("camera").boundingBox())!;
      expect(1440 - (camera.x + camera.width)).toBeLessThanOrEqual(24);
    } finally {
      await page.close();
    }
  }, 60_000);
});
