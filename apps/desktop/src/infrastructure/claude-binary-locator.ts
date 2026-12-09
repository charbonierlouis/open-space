import path from "node:path";

/** Paquet npm du binaire Claude livré avec le SDK, selon la plateforme (sous Linux : glibc puis musl). */
export function claudeBinaryCandidates(platform: string, arch: string): string[] {
  const base = `@anthropic-ai/claude-agent-sdk-${platform}-${arch}`;
  if (platform === "win32") return [`${base}/claude.exe`];
  if (platform === "linux") return [`${base}/claude`, `${base}-musl/claude`];
  return [`${base}/claude`];
}

/**
 * Chemin du binaire Claude embarqué, ou `null`. `resolve` résout un identifiant de module à partir
 * du dossier du SDK (lève s'il est introuvable).
 */
export function locateClaudeBinary(
  platform: string,
  arch: string,
  resolve: (id: string) => string,
): string | null {
  for (const candidate of claudeBinaryCandidates(platform, arch)) {
    try {
      return resolve(candidate);
    } catch {
      // Paquet absent : on essaie le suivant.
    }
  }
  return null;
}

/** Binaire Claude de l'app empaquetée (#81) : `<resources>/claude/claude[.exe]`, hors asar. */
export function packagedClaudeBinaryPath(resourcesPath: string, platform: string): string {
  return path.join(resourcesPath, "claude", platform === "win32" ? "claude.exe" : "claude");
}

export interface ResolveClaudeBinaryOptions {
  /** `app.isPackaged`. */
  isPackaged: boolean;
  /** `process.resourcesPath`. */
  resourcesPath: string;
  platform: string;
  arch: string;
  /** Résolution d'un module à partir du dossier du SDK (lève s'il est introuvable). */
  resolve: (id: string) => string;
  exists: (file: string) => boolean;
}

/**
 * Binaire Claude à lancer, ou `null`. Empaquetée : celui copié dans les ressources (#81), jamais
 * celui de l'archive asar (un processus ne peut pas y être lancé). En développement : celui du
 * paquet de plateforme du SDK.
 */
export function resolveClaudeBinary(options: ResolveClaudeBinaryOptions): string | null {
  const { isPackaged, resourcesPath, platform, arch, resolve, exists } = options;
  if (isPackaged) {
    const embedded = packagedClaudeBinaryPath(resourcesPath, platform);
    return exists(embedded) ? embedded : null;
  }
  return locateClaudeBinary(platform, arch, resolve);
}
