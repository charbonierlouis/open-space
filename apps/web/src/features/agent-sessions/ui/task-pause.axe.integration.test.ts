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
 * Pause et reprise d'une tâche (#423) dans un VRAI Chromium avec les vrais composants et le vrai CSS :
 * axe-core (WCAG A/AA) en 1280 et 320 px, bascule au clavier, annonces, abandon. Ignoré sans navigateur
 * (OPEN_SPACE_BROWSER_EXECUTABLE).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const require = createRequire(import.meta.url);
const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentLivePanel } from "@/features/agent-sessions/ui/agent-live-panel";
import { agentLiveView } from "@/features/agent-sessions/ui/agent-live-view";
import { TaskMessageComposer } from "@/features/agent-sessions/ui/task-message-composer";
import { TaskPauseButton, TaskPauseNotice } from "@/features/agent-sessions/ui/task-pause-control";
import { taskPauseView } from "@/features/agent-sessions/ui/task-pause-view";
import { applyToPauses } from "@/features/agent-sessions/domain/task-pause";
const ref = { agentId: "a1", taskId: "t1", attemptId: "at1" };
const task = { id: "t1", title: "Page d'accueil", description: "Refais le haut de page.", status: "in_progress", agentId: "a1", updatedAt: 0 };
function App() {
  const [pauses, setPauses] = useState({});
  const emit = (event) => setPauses((known) => applyToPauses(known, event));
  window.__EMIT__ = (event) => emit({ ...ref, ...event });
  const view = agentLiveView({
    agentId: "a1", name: "Camille", officeName: "Studio", tasks: [task], linked: true, now: 0, pauses,
    activity: { agentId: "a1", taskId: "t1", activity: "editing", since: 0 },
  });
  const pause = taskPauseView({ ...pauses.t1, name: "Camille", phase: view.current.phase, supported: true, linked: true });
  const request = (command) => () => emit({ type: "task_control_requested", command, taskId: "t1" });
  return (
    <main className="py-6">
      <h1 className="px-6 text-2xl font-bold">Camille</h1>
      <h2 className="px-6 pb-3">En direct</h2>
      <AgentLivePanel
        name="Camille" view={view} onViewTasks={() => {}} onAssignTask={() => {}} onInterrupt={() => null}
        entries={[{ id: 1, at: 0, kind: "edit", text: "checkout.tsx" }, { id: 2, at: 0, kind: "paused" }]}
        composer={<>
          <TaskPauseNotice view={pause} />
          <TaskMessageComposer
            name="Camille" availability="available" task={{ taskId: ref.taskId, title: task.title, attemptId: ref.attemptId }} entries={[]} onSend={() => true}
            paused={view.current.phase === "paused"}
            actions={<TaskPauseButton view={pause} onPause={request("pause")} onResume={request("resume")} />}
          />
        </>}
      />
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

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
    "features/agent-sessions/ui/agent-live-panel.tsx",
    "features/agent-sessions/ui/task-message-composer.tsx",
    "features/agent-sessions/ui/task-pause-control.tsx",
    "shared/ui/button.ts",
    "shared/ui/focus-ring.ts",
  ];
  const sources = await Promise.all(files.map((file) => readFile(path.join(SRC, file), "utf8")));
  const words = new Set((sources.join("\n") + HARNESS).split(/[\s"'`]+/).filter(Boolean));
  return compiler.build([...words]);
}

describe.skipIf(!available)("Pause et reprise : axe-core et clavier — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;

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
    const bundle = result.outputFiles[0]?.text ?? "";
    const css = await stylesheet();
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
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  }, 60_000);

  const open = async (width: number): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.goto(origin);
    await page.getByRole("textbox", { name: "Écrire à Camille" }).waitFor();
    return page;
  };

  const violations = async (page: Page) => {
    await page.addScriptTag({
      content: await readFile(require.resolve("axe-core/axe.min.js"), "utf8"),
    });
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

  const emit = (page: Page, event: Record<string, unknown>) =>
    page.evaluate(
      (sent) => (window as never as { __EMIT__: (e: unknown) => void }).__EMIT__(sent),
      event,
    );
  const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent);

  for (const width of [1280, 320]) {
    it(`${width} px : pause puis reprise au clavier, le bouton garde le focus et tout est annoncé`, async () => {
      const page = await open(width);
      try {
        await page.getByRole("button", { name: "Mettre en pause" }).focus();
        await page.keyboard.press("Enter");
        await page.getByRole("status").filter({ hasText: "Mise en pause…" }).waitFor();
        expect(await focused(page)).toBe("Mise en pause…");
        await emit(page, { type: "task_paused" });
        await page.getByRole("status").filter({ hasText: "Camille est en pause" }).waitFor();
        expect(await focused(page)).toBe("Reprendre");
        expect(await violations(page)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

        await page.keyboard.press("Enter");
        await emit(page, {
          type: "task_control_rejected",
          command: "resume",
          reason: "capacity_reached",
        });
        await page.getByRole("alert").filter({ hasText: "places sont prises" }).waitFor();
        expect(await focused(page)).toBe("Reprendre");
        expect(await violations(page)).toEqual([]);

        await page.keyboard.press("Enter");
        await emit(page, { type: "task_resumed" });
        await page.getByRole("button", { name: "Mettre en pause" }).waitFor();
        expect(await focused(page)).toBe("Mettre en pause");
      } finally {
        await page.close();
      }
    }, 60_000);

    it(`${width} px : abandonner une tâche en pause demande une confirmation qui dit la suite`, async () => {
      const page = await open(width);
      try {
        await emit(page, { type: "task_paused" });
        await page.getByRole("button", { name: "Abandonner" }).click();
        await page.getByRole("alertdialog", { name: "Abandonner la tâche de Camille ?" }).waitFor();
        expect(await focused(page)).toBe("Laisser en pause");
        expect(await violations(page)).toEqual([]);
        await page.keyboard.press("Escape");
        expect(await focused(page)).toBe("Abandonner");
      } finally {
        await page.close();
      }
    }, 60_000);
  }
});
