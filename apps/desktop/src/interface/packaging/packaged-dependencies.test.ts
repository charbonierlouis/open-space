import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

// Compilation locale des composants React (#153) dans l'application empaquetée. electron-builder
// (pnpm) n'embarque que ce que `apps/desktop` déclare ou que la résolution stricte de pnpm lui
// expose : `require.resolve` depuis ce dossier réussit à tort, via le `node_modules` racine. Constaté
// avec `electron-builder --linux --dir` : sans déclaration directe, l'application empaquetée n'a ni
// `@esbuild/<plateforme>` (esbuild lève « package could not be found ») ni `react-is` (pair de
// recharts : « Could not resolve react-is »). On vérifie donc le `node_modules` DIRECT du paquet.
const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const direct = (name: string) => path.join(packageDir, "node_modules", name, "package.json");
const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

/** Cibles de l'installeur (voir `electron-builder.config.mjs`). */
const TARGET_BINARIES = [
  "@esbuild/darwin-arm64",
  "@esbuild/darwin-x64",
  "@esbuild/win32-x64",
  "@esbuild/linux-x64",
];

describe("dépendances de compilation exposées directement à apps/desktop (#153)", () => {
  it.each(["esbuild", "tailwindcss", "react", "react-dom", "lucide-react", "recharts"])(
    "%s est une dépendance directe",
    (name) => {
      expect(existsSync(direct(name))).toBe(true);
    },
  );

  it("react-is (pair de recharts) est déclaré par desktop et installé directement", () => {
    expect(manifest.dependencies["react-is"]).toBeDefined();
    expect(existsSync(direct("react-is"))).toBe(true);
  });

  it("le binaire natif d'esbuild de la plateforme courante est installé directement", () => {
    expect(existsSync(direct(`@esbuild/${process.platform}-${process.arch}`))).toBe(true);
  });

  it.each(TARGET_BINARIES)(
    "%s est déclaré en dépendance optionnelle, à la version d'esbuild",
    (name) => {
      const esbuildVersion = (
        JSON.parse(readFileSync(direct("esbuild"), "utf8")) as { version: string }
      ).version;
      expect(manifest.optionalDependencies?.[name]).toBe(esbuildVersion);
    },
  );
});

describe("archive asar : tout ce que lit le binaire d'esbuild est hors de l'archive (#153)", () => {
  const globToRegExp = (glob: string) =>
    new RegExp(
      `^${glob.replace(/\*\*\/|\*\*|\*|[.+?^${}()|[\]\\]/g, (token) =>
        token === "**/"
          ? "(?:.*/)?"
          : token === "**"
            ? ".*"
            : token === "*"
              ? "[^/]*"
              : `\\${token}`,
      )}$`,
    );

  it("asarUnpack couvre les six bibliothèques et toutes leurs dépendances", async () => {
    const config = (
      (await import(pathToFileURL(path.join(packageDir, "electron-builder.config.mjs")).href)) as {
        default: { asarUnpack?: string[] };
      }
    ).default;
    const patterns = (config.asarUnpack ?? []).map(globToRegExp);
    // Recherche `node_modules/<nom>/package.json` en remontant (certains paquets, comme d3-*, ne
    // l'exposent pas dans `exports` : `require.resolve` ne les verrait pas).
    const find = (name: string, from: string): string | null => {
      for (let dir = from; ; dir = path.dirname(dir)) {
        const candidate = path.join(dir, "node_modules", name, "package.json");
        if (existsSync(candidate)) return realpathSync(candidate);
        if (path.dirname(dir) === dir) return null;
      }
    };
    const seen = new Map<string, string>();
    const walk = (name: string, from: string) => {
      const manifestPath = find(name, from);
      if (manifestPath === null) return;
      if (seen.has(manifestPath)) return;
      const json = JSON.parse(readFileSync(manifestPath, "utf8")) as {
        name: string;
        dependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      seen.set(manifestPath, json.name);
      for (const child of Object.keys({ ...json.dependencies, ...json.peerDependencies })) {
        if (!child.startsWith("@types/")) walk(child, path.dirname(manifestPath));
      }
    };
    for (const name of [
      "esbuild",
      "react",
      "react-dom",
      "lucide-react",
      "recharts",
      "tailwindcss",
    ]) {
      walk(name, packageDir);
    }
    for (const name of TARGET_BINARIES) walk(name, packageDir);
    const uncovered = [...seen.values()].filter(
      (name) => !patterns.some((pattern) => pattern.test(`node_modules/${name}/index.js`)),
    );
    expect(uncovered).toEqual([]);
    // Et ce n'est plus tout `node_modules` : les autres paquets restent dans l'archive.
    expect(patterns.some((pattern) => pattern.test("node_modules/ws/index.js"))).toBe(false);
  });
});
