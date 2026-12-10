import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { packagedClaudeBinaryPath } from "../../infrastructure/claude-binary-locator";
import { shellPaths } from "../../infrastructure/shell-paths";

// Cohérence de la configuration d'empaquetage (#81) avec les chemins que la coque résout à
// l'exécution : tout fichier lu par `main.ts` doit être embarqué, au bon endroit.

const packageDir = path.resolve(import.meta.dirname, "..", "..", "..");

interface FileSet {
  from: string;
  to: string;
  filter?: string[];
}
interface BuilderConfig {
  appId: string;
  productName: string;
  directories: { output: string; buildResources: string };
  files: string[];
  extraResources: FileSet[];
  asar: boolean;
  asarUnpack?: string[];
  publish: { provider: string; owner: string; repo: string; releaseType?: string };
  mac: {
    target: Array<{ target: string; arch: string[] }>;
    hardenedRuntime: boolean;
    entitlements: string;
    entitlementsInherit: string;
  };
  win: { target: Array<{ target: string; arch: string[] }> };
  linux: { target: Array<{ target: string; arch: string[] }>; artifactName?: string };
  artifactName: string;
  dmg: { artifactName: string };
  nsis: { artifactName: string };
}

const config = (
  (await import(pathToFileURL(path.join(packageDir, "electron-builder.config.mjs")).href)) as {
    default: BuilderConfig;
  }
).default;

/** Vrai si un des motifs inclusifs de `files` couvre ce chemin relatif (motifs `dossier/**`). */
const included = (relative: string) =>
  config.files.some(
    (pattern) => pattern.endsWith("/**/*") && relative.startsWith(pattern.slice(0, -4)),
  );

describe("configuration d'electron-builder", () => {
  it("archive asar avec le code compilé, le package.json et les ressources lues par main.ts", () => {
    expect(config.asar).toBe(true);
    const dist = path.join(packageDir, "dist");
    const paths = shellPaths(dist);
    for (const file of [
      paths.hostPath,
      paths.consentPreloadPath,
      paths.consentHtmlPath,
      path.join(paths.assetsDir, "consent", "consent.css"),
      path.join(paths.assetsDir, "consent", "consent-renderer.js"),
      path.join(paths.assetsDir, "tray-icon.png"),
      path.join(paths.assetsDir, "trayIconTemplate.png"),
      path.join(paths.assetsDir, "trayIconTemplate@2x.png"),
    ]) {
      expect(included(path.relative(packageDir, file).split(path.sep).join("/"))).toBe(true);
    }
    expect(config.files).toContain("package.json");
  });

  it("le binaire Claude de la plateforme cible est copié hors asar, là où la coque le cherche", () => {
    const claude = config.extraResources.find((set) => set.to === "claude");
    expect(claude?.from).toBe("release/staging/claude/${platform}-${arch}");
    // `packagedClaudeBinaryPath` cherche `<resources>/claude/claude[.exe]`.
    expect(path.dirname(packagedClaudeBinaryPath("/r", "linux"))).toBe(path.join("/r", claude!.to));
    // Les paquets de plateforme du SDK (≈ 200 Mo chacun) ne vont pas dans l'archive asar.
    expect(config.files).toContain("!**/node_modules/@anthropic-ai/claude-agent-sdk-*/**");
  });

  it("installeurs : dmg + zip (mises à jour) Apple Silicon et Intel, NSIS Windows, AppImage Linux", () => {
    expect(config.mac.target).toEqual([
      { target: "dmg", arch: ["arm64", "x64"] },
      { target: "zip", arch: ["arm64", "x64"] },
    ]);
    expect(config.win.target).toEqual([{ target: "nsis", arch: ["x64"] }]);
    expect(config.linux.target).toEqual([{ target: "AppImage", arch: ["x64"] }]);
  });

  it("macOS : runtime renforcé et droits du binaire Claude présents dans le dépôt", () => {
    expect(config.mac.hardenedRuntime).toBe(true);
    for (const file of [config.mac.entitlements, config.mac.entitlementsInherit]) {
      const plist = readFileSync(path.join(packageDir, file), "utf8");
      // Le binaire Claude (Bun) compile à la volée : sans ces droits, macOS le tue au lancement.
      expect(plist).toContain("com.apple.security.cs.allow-jit");
      expect(plist).toContain("com.apple.security.cs.allow-unsigned-executable-memory");
    }
  });

  it("mises à jour : Releases GitHub publiées (pas de brouillon) du dépôt", () => {
    expect(config.publish).toEqual({
      provider: "github",
      owner: "charbonierlouis",
      repo: "open-space",
      releaseType: "release",
    });
  });

  it("installeurs téléchargés par les utilisateurs : noms fixes, sans version (#82)", () => {
    // Le site pointe vers `releases/latest/download/<nom>` : ces noms ne doivent jamais changer
    // (ils sont aussi dans `apps/web/.../desktop-downloads.config.ts`).
    expect(config.dmg.artifactName).toBe("Open-Space-mac-${arch}.${ext}");
    expect(config.nsis.artifactName).toBe("Open-Space-Setup.${ext}");
    expect(config.linux.artifactName).toBe("Open-Space-linux-x86_64.${ext}");
  });

  it("fichiers de mise à jour : le zip macOS garde la version, donc jamais le nom du dmg", () => {
    // Deux fichiers de même nom dans une Release feraient échouer la publication.
    expect(config.artifactName).toContain("${version}");
    expect(config.artifactName).toContain("${ext}");
  });

  it("aucun secret dans la configuration (certificats et mots de passe viennent de la CI)", () => {
    const text = readFileSync(path.join(packageDir, "electron-builder.config.mjs"), "utf8");
    expect(text).not.toMatch(/certificatePassword|cscKeyPassword|appleIdPassword|-----BEGIN/);
  });
});

describe("compilation locale des composants React du bridge (#153)", () => {
  /** Motif glob d'electron-builder (`**`, `*`) en expression régulière. */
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
  const unpacked = (file: string) =>
    (config.asarUnpack ?? []).some((pattern) => globToRegExp(pattern).test(file));

  it.each([
    "node_modules/@esbuild/darwin-arm64/bin/esbuild",
    "node_modules/@esbuild/win32-x64/esbuild.exe",
    "node_modules/esbuild/lib/main.js",
    "node_modules/react/index.js",
    "node_modules/react-dom/client.js",
    "node_modules/lucide-react/dist/esm/lucide-react.js",
    "node_modules/recharts/es6/index.js",
    "node_modules/@reduxjs/toolkit/dist/redux-toolkit.modern.mjs",
    "node_modules/tailwindcss/index.css",
  ])("%s est hors de l'archive asar (lu par le binaire natif d'esbuild)", (file) => {
    expect(unpacked(file)).toBe(true);
  });

  it("l'application embarque les dépendances de compilation du bridge, aux mêmes versions", () => {
    const read = (dir: string) =>
      (
        JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
          dependencies: Record<string, string>;
        }
      ).dependencies;
    const bridge = read(path.resolve(packageDir, "..", "bridge"));
    const desktop = read(packageDir);
    for (const name of [
      "esbuild",
      "react",
      "react-dom",
      "lucide-react",
      "recharts",
      "tailwindcss",
    ]) {
      expect(bridge[name], name).toBeDefined();
      expect(desktop[name], name).toBe(bridge[name]);
    }
  });
});
