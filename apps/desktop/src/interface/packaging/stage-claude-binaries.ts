// Préparation de l'empaquetage (#81) : copie le binaire Claude du SDK propre à chaque architecture
// cible dans `release/staging/claude/<plateforme>-<arch>/`, d'où electron-builder le place dans
// `resources/claude/` (`extraResources`), hors de l'archive asar.
// Usage : `tsx src/interface/packaging/stage-claude-binaries.ts [--platform darwin] [--arch arm64 --arch x64]`
// (par défaut la plateforme et l'architecture courantes). Les paquets des architectures demandées
// doivent être installés (voir docs/desktop-release.md).
import { chmodSync, copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  claudeBinaryCandidates,
  locateClaudeBinary,
} from "../../infrastructure/claude-binary-locator";

export interface StageClaudeBinariesOptions {
  platform: string;
  arches: readonly string[];
  stagingDir: string;
  /** Résolution d'un module à partir du dossier du SDK (lève s'il est introuvable). */
  resolve: (id: string) => string;
  copy: (from: string, to: string) => void;
}

/**
 * Copie le binaire de chaque architecture ; renvoie les chemins copiés. Échoue avant toute copie si
 * le paquet d'une architecture manque : jamais un installeur sans binaire Claude.
 */
export function stageClaudeBinaries(options: StageClaudeBinariesOptions): string[] {
  const { platform, arches, stagingDir, resolve, copy } = options;
  const sources = arches.map((arch) => {
    const source = locateClaudeBinary(platform, arch, resolve);
    if (source === null) {
      throw new Error(
        `Binaire Claude introuvable pour ${platform}-${arch} (paquets essayés : ${claudeBinaryCandidates(platform, arch).join(", ")}).`,
      );
    }
    return { arch, source };
  });
  return sources.map(({ arch, source }) => {
    const target = path.join(
      stagingDir,
      `${platform}-${arch}`,
      platform === "win32" ? "claude.exe" : "claude",
    );
    copy(source, target);
    return target;
  });
}

/** Options de la ligne de commande : `--platform <p>` et `--arch <a>` (répétable). */
export function parseStageArgs(
  args: readonly string[],
  currentPlatform: string,
  currentArch: string,
): { platform: string; arches: string[] } {
  let platform = currentPlatform;
  const arches: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const option = args[i];
    const value = args[i + 1];
    if (option !== "--platform" && option !== "--arch") {
      throw new Error(`Option inconnue : ${option}`);
    }
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Valeur manquante pour ${option}`);
    }
    if (option === "--platform") platform = value;
    else arches.push(value);
    i += 1;
  }
  return { platform, arches: arches.length > 0 ? arches : [currentArch] };
}

/** Exécution en ligne de commande (jamais à l'import, pour les tests). */
function main(): void {
  const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const { platform, arches } = parseStageArgs(
    process.argv.slice(2),
    process.platform,
    process.arch,
  );
  // Les paquets de plateforme sont des dépendances optionnelles du SDK : résolus depuis son dossier.
  const fromPackage = createRequire(path.join(packageDir, "package.json"));
  const fromSdk = createRequire(fromPackage.resolve("@anthropic-ai/claude-agent-sdk"));
  const staged = stageClaudeBinaries({
    platform,
    arches,
    stagingDir: path.join(packageDir, "release", "staging", "claude"),
    resolve: (id) => fromSdk.resolve(id),
    copy: (from, to) => {
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
      chmodSync(to, 0o755);
    },
  });
  for (const file of staged) console.log(`Binaire Claude prêt : ${file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
