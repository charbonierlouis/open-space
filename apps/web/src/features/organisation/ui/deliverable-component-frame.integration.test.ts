import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildContentSecurityPolicy } from "@/security/security-headers";
import { componentFrame } from "./deliverable-component-frame";

/**
 * Critère d'acceptation de #153 : un composant React s'affiche, réagit aux clics, et n'a aucun accès
 * au réseau ni à l'application. Essai avec un VRAI Chromium (variable OPEN_SPACE_BROWSER_EXECUTABLE,
 * comme les essais du bridge) : ignoré s'il n'y en a pas. Le bundle IIFE est construit ici par
 * esbuild (le bridge fait de même en production), injecté dans le MÊME `srcdoc` et le MÊME cadre que
 * l'application, servie avec sa vraie CSP.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const COMPONENT = `
import { useState } from "react";
export default function Compteur() {
  const [count, setCount] = useState(0);
  const [network, setNetwork] = useState("en attente");
  const [isolation, setIsolation] = useState("en attente");
  const probe = async () => {
    try {
      await fetch("__PROBE_URL__");
      setNetwork("accessible");
    } catch {
      setNetwork("bloqué");
    }
    try {
      void window.parent.document.title;
      setIsolation("accès à la page");
    } catch {
      setIsolation("isolé");
    }
    try {
      void document.cookie;
      setIsolation((current) => current + " ; cookies accessibles");
    } catch {
      setIsolation((current) => current + " ; cookies refusés");
    }
  };
  return (
    <main>
      <button type="button" onClick={() => setCount(count + 1)}>Cliquer ({count})</button>
      <button type="button" onClick={probe}>Sonder</button>
      <p id="network">{network}</p>
      <p id="isolation">{isolation}</p>
    </main>
  );
}`;

describe.skipIf(!available)("composant React compilé dans le cadre isolé — Chromium réel", () => {
  let http: Server;
  let origin = "";
  let browser: Browser;
  const hits: string[] = [];
  let bundle = "";

  beforeAll(async () => {
    http = createServer((request, response) => {
      hits.push(`${request.method} ${request.url}`);
      if (request.url === "/") {
        const frame = componentFrame({ bundle, title: "Compteur" });
        if (frame === null) throw new Error("cadre refusé");
        // La page de l'application : sa vraie CSP, et le même cadre que l'aperçu.
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.setHeader("content-security-policy", buildContentSecurityPolicy({ isDev: false }));
        response.end(
          `<!doctype html><title>app</title><iframe id="cadre" title="${frame.title}" sandbox="${frame.sandbox}" referrerpolicy="${frame.referrerPolicy}" srcdoc="${frame.srcdoc
            .replaceAll("&", "&amp;")
            .replaceAll('"', "&quot;")}" style="width:600px;height:400px"></iframe>`,
        );
        return;
      }
      response.end("sonde atteinte");
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    // L'adresse sondée est une vraie adresse locale : si le réseau était ouvert, elle serait atteinte.
    const source = COMPONENT.replace("__PROBE_URL__", `${origin}/sonde`);
    const result = await build({
      stdin: {
        contents: `
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import Compteur from "./component";
// Le script s'exécute avant que le corps du document existe (srcdoc : doctype, CSP, script).
addEventListener("DOMContentLoaded", () => {
  const host = document.createElement("div");
  document.body.append(host);
  createRoot(host).render(createElement(Compteur));
});`,
        resolveDir: fileURLToPath(new URL("../../../../", import.meta.url)),
        loader: "tsx",
      },
      plugins: [
        {
          name: "composant",
          setup(b) {
            b.onResolve({ filter: /^\.\/component$/ }, () => ({
              path: "component",
              namespace: "composant",
            }));
            b.onLoad({ filter: /.*/, namespace: "composant" }, () => ({
              contents: source,
              loader: "tsx",
              resolveDir: fileURLToPath(new URL("../../../../", import.meta.url)),
            }));
          },
        },
      ],
      bundle: true,
      format: "iife",
      platform: "browser",
      minify: true,
      write: false,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
    });
    bundle = result.outputFiles[0]?.text ?? "";

    browser = await chromium.launch({
      executablePath: executable,
      headless: true,
      chromiumSandbox:
        process.env.OPEN_SPACE_BROWSER_NO_SANDBOX !== "1" &&
        (typeof process.getuid === "function" ? process.getuid() !== 0 : true),
    });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
  });

  it("s'affiche, réagit aux clics, et n'atteint ni le réseau ni la page de l'application", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(origin);
      const frame = page.frameLocator("#cadre");

      const button = frame.getByRole("button", { name: /Cliquer/ });
      await expect(button.textContent()).resolves.toBe("Cliquer (0)");
      await button.click();
      await button.click();
      await expect(button.textContent()).resolves.toBe("Cliquer (2)");

      await frame.getByRole("button", { name: "Sonder" }).click();
      await frame.locator("#network").filter({ hasText: "bloqué" }).waitFor({ timeout: 10_000 });
      await frame.locator("#isolation").filter({ hasText: "isolé" }).waitFor({ timeout: 10_000 });
      expect(await frame.locator("#isolation").textContent()).toBe("isolé ; cookies refusés");
      expect(hits).not.toContain("GET /sonde");
    } finally {
      await page.close();
    }
  }, 60_000);
});
