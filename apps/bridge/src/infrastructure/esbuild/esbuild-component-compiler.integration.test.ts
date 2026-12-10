import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  ComponentCompilation,
  ComponentCompileInput,
} from "../../application/ports/component-compiler";
import { containsForbiddenScriptSequence } from "../../domain/workspace/component-compilation";
import { EsbuildComponentCompiler } from "./esbuild-component-compiler";

// Intégration : vrai esbuild, vrai Tailwind, vraies bibliothèques embarquées. Le bundle est exécuté
// dans jsdom (sans réseau : aucune ressource n'est chargée).

const TIMEOUT = 60_000;
const compiler = new EsbuildComponentCompiler();

const compile = (
  source: string,
  language: ComponentCompileInput["language"] = "tsx",
  signal: AbortSignal = new AbortController().signal,
) => compiler.compile({ source, language, signal });

async function bundleOf(source: string, language: ComponentCompileInput["language"] = "tsx") {
  const result = await compile(source, language);
  if (!result.ok) throw new Error(`compilation refusée : ${JSON.stringify(result)}`);
  return result.bundle;
}

function failureOf(result: ComponentCompilation) {
  if (result.ok) throw new Error("échec attendu");
  return result;
}

/** Exécute le bundle dans une page vide et rend la fenêtre. */
function run(bundle: string) {
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  dom.window.eval(bundle);
  return dom.window;
}

describe("EsbuildComponentCompiler — un vrai composant", () => {
  it(
    "embarque React, crée son conteneur, monte l'export par défaut et réagit aux clics",
    async () => {
      const bundle = await bundleOf(`
        import { useState } from "react";
        export default function Compteur() {
          const [n, setN] = useState<number>(0);
          return <button onClick={() => setN(n + 1)}>Clics : {n}</button>;
        }
      `);
      // Autonome : aucune importation ni `require` externe.
      expect(bundle).not.toMatch(/\brequire\(["']react/);
      expect(bundle).not.toMatch(/^\s*import\s/m);
      const window = run(bundle);
      await vi.waitFor(() => expect(window.document.querySelector("button")).not.toBeNull());
      const button = window.document.querySelector("button")!;
      expect(button.textContent).toBe("Clics : 0");
      button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
      await vi.waitFor(() => expect(button.textContent).toBe("Clics : 1"));
      expect(window.document.body.querySelector("div")).not.toBeNull();
    },
    TIMEOUT,
  );

  it(
    "jsx : composant sans type, import nommé de react/jsx-runtime et de react-dom/client admis",
    async () => {
      const bundle = await bundleOf(
        `
        import React from "react";
        import { createRoot } from "react-dom/client";
        export default () => <p id="x">{typeof createRoot}</p>;
      `,
        "jsx",
      );
      const window = run(bundle);
      await vi.waitFor(() =>
        expect(window.document.getElementById("x")?.textContent).toBe("function"),
      );
    },
    TIMEOUT,
  );

  it(
    "Tailwind : le CSS des classes utilisées est généré localement et injecté par le bundle",
    async () => {
      const bundle = await bundleOf(`
        export default () => <div id="t" className="bg-red-500 p-4 md:flex">salut</div>;
      `);
      const window = run(bundle);
      await vi.waitFor(() => expect(window.document.getElementById("t")).not.toBeNull());
      const css = [...window.document.querySelectorAll("style")].map((s) => s.textContent).join("");
      expect(css).toContain(".bg-red-500");
      expect(css).toContain(".p-4");
      expect(css).toMatch(/@media[^{]*\{[^}]*\.md\\:flex/);
      // Une classe jamais utilisée n'est pas générée.
      expect(css).not.toContain(".bg-blue-500");
    },
    TIMEOUT,
  );

  it(
    "lucide-react et recharts sont embarqués",
    async () => {
      const bundle = await bundleOf(`
        import { Camera } from "lucide-react";
        import { BarChart, Bar } from "recharts";
        export default () => (
          <div>
            <Camera data-testid="icone" />
            <BarChart width={300} height={200} data={[{ v: 1 }, { v: 3 }]}>
              <Bar dataKey="v" />
            </BarChart>
          </div>
        );
      `);
      const window = run(bundle);
      await vi.waitFor(() => {
        expect(window.document.querySelector("svg.lucide")).not.toBeNull();
        expect(window.document.querySelector(".recharts-surface")).not.toBeNull();
      });
    },
    TIMEOUT,
  );

  it(
    "une erreur au rendu est affichée dans le cadre par une limite d'erreur",
    async () => {
      const bundle = await bundleOf(`
        export default function Casse(): JSX.Element { throw new Error("boum visible"); }
      `);
      const window = run(bundle);
      await vi.waitFor(() =>
        expect(window.document.querySelector("[role=alert]")?.textContent).toContain(
          "boum visible",
        ),
      );
    },
    TIMEOUT,
  );

  it(
    "ne contient jamais </script ni <!-- même si la source les écrit",
    async () => {
      const bundle = await bundleOf(`
        export default () => <pre id="p">{"</script><!-- </SCRIPT>"}</pre>;
      `);
      expect(containsForbiddenScriptSequence(bundle)).toBe(false);
      const window = run(bundle);
      await vi.waitFor(() =>
        expect(window.document.getElementById("p")?.textContent).toBe("</script><!-- </SCRIPT>"),
      );
    },
    TIMEOUT,
  );
});

describe("EsbuildComponentCompiler — importations", () => {
  let project: string;
  let secretServer: Server;
  let requests = 0;
  let port = 0;

  beforeAll(async () => {
    project = mkdtempSync(path.join(tmpdir(), "os-compile-"));
    writeFileSync(path.join(project, "Voisin.tsx"), "export const SECRET_VOISIN = 'VOISIN_LU';");
    writeFileSync(path.join(project, "tsconfig.json"), '{"compilerOptions":{"jsx":"preserve"}}');
    secretServer = createServer((_req, res) => {
      requests += 1;
      res.end("export default 1");
    });
    await new Promise<void>((resolve) => secretServer.listen(0, "127.0.0.1", resolve));
    port = (secretServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    rmSync(project, { recursive: true, force: true });
    await new Promise((resolve) => secretServer.close(resolve));
  });

  it.each([
    ["axios", "axios"],
    ["relative (fichier voisin)", "./Voisin"],
    ["relative parente", "../autre"],
    ["absolue", "/etc/passwd"],
    ["node:", "node:fs"],
    ["module Node nu", "fs"],
    ["URL https", "https://cdn.example.com/lib.js"],
    ["sous-chemin non admis", "react-dom/server"],
    ["sous-chemin de recharts", "recharts/lib/index"],
    ["style", "./style.css"],
  ])(
    "%s : unsupported_import avec le spécificateur tel qu'écrit",
    async (_name, specifier) => {
      const result = failureOf(
        await compile(
          `import * as m from ${JSON.stringify(specifier)};\nexport default () => <i>{String(m)}</i>;`,
        ),
      );
      expect(result).toEqual({ ok: false, reason: "unsupported_import", module: specifier });
    },
    TIMEOUT,
  );

  it(
    "importation dynamique et require : refusés de la même façon",
    async () => {
      expect(
        failureOf(await compile(`export default () => { import("lodash"); return null; };`)),
      ).toMatchObject({ reason: "unsupported_import", module: "lodash" });
      expect(
        failureOf(await compile(`const x = require("lodash");\nexport default () => x;`)),
      ).toMatchObject({ reason: "unsupported_import", module: "lodash" });
    },
    TIMEOUT,
  );

  it(
    "aucun réseau : une importation par URL locale n'atteint jamais le serveur",
    async () => {
      const url = `http://127.0.0.1:${port}/x.js`;
      const result = failureOf(await compile(`import x from "${url}";\nexport default () => x;`));
      expect(result).toMatchObject({ reason: "unsupported_import", module: url });
      expect(requests).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "aucun fichier du projet n'est lu : le voisin et le tsconfig restent hors de portée",
    async () => {
      const result = failureOf(
        await compile(
          `import { SECRET_VOISIN } from "${path.join(project, "Voisin.tsx")}";\nexport default () => SECRET_VOISIN;`,
        ),
      );
      expect(result.reason).toBe("unsupported_import");
      expect(JSON.stringify(result)).not.toContain("VOISIN_LU");
    },
    TIMEOUT,
  );
});

describe("EsbuildComponentCompiler — erreurs de compilation", () => {
  it(
    "erreur de syntaxe : ligne, colonne et texte, sans chemin",
    async () => {
      const result = failureOf(
        await compile(`export default function A() {\n  return <div>;\n}\n`),
      );
      expect(result.reason).toBe("compile_error");
      const message = (result as { message: string }).message;
      expect(message).toMatch(/^ligne \d+, colonne \d+ : \S/);
      expect(message).not.toMatch(/[\\/]/);
    },
    TIMEOUT,
  );

  it(
    "erreur de type TypeScript invalide à la syntaxe : compile_error",
    async () => {
      const result = failureOf(await compile(`const x: = 1;\nexport default () => null;`));
      expect(result.reason).toBe("compile_error");
    },
    TIMEOUT,
  );

  it(
    "pas d'export par défaut : compile_error explicite",
    async () => {
      const result = failureOf(await compile(`export const A = () => <div />;`));
      expect(result).toEqual({
        ok: false,
        reason: "compile_error",
        message: expect.stringContaining("export par défaut"),
      });
    },
    TIMEOUT,
  );

  it(
    "délai dépassé : compile_error « délai de compilation dépassé »",
    async () => {
      const slow = new EsbuildComponentCompiler({ timeoutMs: 1 });
      const result = await slow.compile({
        source: `export default () => <div className="p-4" />;`,
        language: "tsx",
        signal: new AbortController().signal,
      });
      expect(result).toEqual({
        ok: false,
        reason: "compile_error",
        message: "délai de compilation dépassé",
      });
    },
    TIMEOUT,
  );

  it(
    "annulation : la promesse est rejetée",
    async () => {
      const controller = new AbortController();
      const pending = compile(`export default () => null;`, "tsx", controller.signal);
      controller.abort();
      await expect(pending).rejects.toThrow();
      await expect(
        compile(`export default () => null;`, "tsx", controller.signal),
      ).rejects.toThrow();
    },
    TIMEOUT,
  );
});
