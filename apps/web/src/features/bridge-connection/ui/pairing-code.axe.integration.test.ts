import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROTOCOL_VERSION } from "@open-space/shared/contracts";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { compile } from "tailwindcss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAIRING_TEXT } from "./pairing-code-view";

/**
 * Liaison par code (#252) : parcours, focus et audit axe-core de la fenêtre dans un VRAI Chromium,
 * avec la vraie connexion et le vrai CSS. Seule l'application de bureau est simulée (WebSocket).
 * Ignoré sans navigateur (OPEN_SPACE_BROWSER_EXECUTABLE) ; avec OPEN_SPACE_SCREENSHOT_DIR, une
 * capture par écran.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const screenshotDir = process.env.OPEN_SPACE_SCREENSHOT_DIR;

const WEB_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = path.join(WEB_ROOT, "src");
const require = createRequire(import.meta.url);

const stubs: Plugin = {
  name: "doubles",
  setup(bundle) {
    bundle.onResolve({ filter: /^\.\/claude-login-panel$/ }, () => ({
      path: "claude",
      namespace: "double",
    }));
    bundle.onLoad({ filter: /.*/, namespace: "double" }, () => ({
      contents: "export const ClaudeLoginPanel = () => null;",
      loader: "js",
    }));
  },
};

const HARNESS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ModalWindow } from "@/shared/ui/modal-window";
import { connectionSubtitle } from "@/app/shell/open-panel";
import { BridgeConnectionProvider } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { DesktopDownloadPanel } from "@/features/bridge-connection/ui/desktop-download-panel";
import { useDeviceKind } from "@/features/bridge-connection/ui/use-device-kind";
function App() {
  const [open, setOpen] = useState(true);
  const device = useDeviceKind();
  return (
    <BridgeConnectionProvider>
      <main>
        <h1>Open Space</h1>
        {open && (
          <ModalWindow wide title="Reliez votre ordinateur" subtitle={connectionSubtitle(device)} onClose={() => setOpen(false)}>
            <DesktopDownloadPanel device={device} onLater={() => setOpen(false)} />
          </ModalWindow>
        )}
      </main>
    </BridgeConnectionProvider>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const RULE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Ce que fait l'application de bureau simulée à la réception d'un code. */
type Desktop = "accepts" | "refuses" | "locks" | "absent";

async function stylesheet(): Promise<string> {
  const root = path.dirname(require.resolve("tailwindcss/package.json"));
  const compiler = await compile(await readFile(path.join(SRC, "app/globals.css"), "utf8"), {
    base: root,
    loadStylesheet: async (id, base) => {
      const file = id === "tailwindcss" ? path.join(root, "index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  const folders = [path.join(SRC, "features/bridge-connection/ui"), path.join(SRC, "shared/ui")];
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

describe.skipIf(!available)("liaison par code (#252) : Chromium réel", () => {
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
      plugins: [stubs],
      alias: { "@": SRC },
      define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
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
    browser = await chromium.launch({ executablePath: executable, headless: true });
    if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  });

  const withPage = async (
    options: { width: number; desktop?: Desktop; userAgent?: string },
    run: (page: Page, codes: string[]) => Promise<void>,
  ) => {
    const { width, desktop = "accepts", userAgent } = options;
    const page = await browser.newPage({ viewport: { width, height: 800 }, userAgent });
    page.setDefaultTimeout(5_000);
    const codes: string[] = [];
    await page.routeWebSocket(/^ws:\/\/(127\.0\.0\.1|localhost):/, (socket) => {
      if (desktop === "absent") {
        void socket.close({ code: 1011 });
        return;
      }
      const send = (message: object) => socket.send(JSON.stringify(message));
      socket.onMessage((data) => {
        const message = JSON.parse(String(data)) as { type: string; code?: string };
        if (message.type !== "app.pair") return;
        codes.push(message.code ?? "");
        if (desktop === "accepts") {
          send({ type: "bridge.paired", token: "jeton-de-test" });
          send({
            type: "bridge.hello",
            protocolVersion: PROTOCOL_VERSION,
            bridgeVersion: "99.0.0",
            launchMode: "desktop",
          });
          return;
        }
        const reason = desktop === "refuses" ? "invalid_code" : "too_many_attempts";
        send({ type: "bridge.rejected", reason, protocolVersion: PROTOCOL_VERSION });
      });
    });
    try {
      await page.goto(origin);
      await run(page, codes);
    } finally {
      await page.close();
    }
  };

  const violations = async (page: Page) => {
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

  const layout = (page: Page) =>
    page.evaluate(() => {
      const box = document.querySelector("[data-modal-scroll]") as HTMLElement;
      const small = [...box.querySelectorAll<HTMLElement>("a, button, input")]
        .filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 43.5)
        .map((el) => el.textContent);
      return { small, overflow: box.scrollWidth > box.clientWidth };
    });

  const shot = async (page: Page, name: string) => {
    if (screenshotDir) {
      await page.evaluate(() => {
        for (const animation of document.getAnimations()) animation.finish();
      });
      await page.screenshot({ path: path.join(screenshotDir, `c252-${name}.png`) });
    }
  };

  const field = (page: Page) => page.getByRole("textbox", { name: PAIRING_TEXT.label });
  const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
  const enter = async (page: Page, code: string) => {
    await field(page).fill(code);
    await field(page).press("Enter");
  };

  for (const width of [320, 1280]) {
    it(`ordinateur, ${width} px : relie au clavier avec un code tapé librement`, async () => {
      await withPage({ width }, async (page, codes) => {
        await field(page).waitFor();
        expect(await page.getByRole("link", { name: /^Télécharger pour/ }).count()).toBe(4);
        expect(await layout(page)).toEqual({ small: [], overflow: false });
        expect(await violations(page)).toEqual([]);
        await shot(page, `ordinateur-${width}`);
        await enter(page, " k7m 4qx ");
        await page.getByText(PAIRING_TEXT.connected).waitFor();
        expect(codes).toEqual(["K7M4QX"]);
        await expect
          .poll(() => page.evaluate(() => document.activeElement?.textContent))
          .toBe(PAIRING_TEXT.close);
        await shot(page, `relie-${width}`);
        await button(page, PAIRING_TEXT.close).press("Enter");
        await page.getByRole("dialog").waitFor({ state: "detached" });
      });
    }, 60_000);

    it(`mobile, ${width} px : message seul et « Plus tard »`, async () => {
      await withPage({ width, userAgent: IPHONE }, async (page) => {
        await page.getByText(PAIRING_TEXT.mobile).waitFor();
        expect(await page.getByRole("textbox").count()).toBe(0);
        expect(await page.getByRole("link").count()).toBe(0);
        expect(await layout(page)).toEqual({ small: [], overflow: false });
        expect(await violations(page)).toEqual([]);
        await shot(page, `mobile-${width}`);
        await button(page, PAIRING_TEXT.later).click();
        await page.getByRole("dialog").waitFor({ state: "detached" });
      });
    }, 60_000);
  }

  it.each(["", "K7M"])(
    "code « %s » : message, rien n'est envoyé",
    async (code) => {
      await withPage({ width: 1280 }, async (page, codes) => {
        await enter(page, code);
        await page.getByRole("status").getByText(PAIRING_TEXT.malformed).waitFor();
        expect(await field(page).getAttribute("aria-invalid")).toBe("true");
        expect(codes).toEqual([]);
      });
    },
    60_000,
  );

  it.each([
    ["refuses", PAIRING_TEXT.refused],
    ["locks", PAIRING_TEXT.tooManyAttempts],
    ["absent", PAIRING_TEXT.notRunning],
  ] as const)(
    "application « %s » : message, puis nouvel essai possible",
    async (desktop, text) => {
      await withPage({ width: 320, desktop }, async (page, codes) => {
        await enter(page, "K7M-4QX");
        await page.getByRole("status").getByText(text).waitFor();
        expect(await violations(page)).toEqual([]);
        await shot(page, desktop);
        await field(page).fill("ABC-234");
        await field(page).press("Enter");
        if (desktop !== "absent") await expect.poll(() => codes).toEqual(["K7M4QX", "ABC234"]);
        await expect
          .poll(() => button(page, PAIRING_TEXT.submit).getAttribute("aria-disabled"))
          .toBe("false");
      });
    },
    60_000,
  );
});
