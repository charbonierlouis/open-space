import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/** Paquet npm du binaire Claude livré avec le SDK, selon la plateforme (sous Linux : glibc puis musl). */
export function claudeBinaryCandidates(platform: string, arch: string): string[] {
  const base = `@anthropic-ai/claude-agent-sdk-${platform}-${arch}`;
  if (platform === "win32") return [`${base}/claude.exe`];
  if (platform === "linux") return [`${base}/claude`, `${base}-musl/claude`];
  return [`${base}/claude`];
}

export interface ResolveLoginBinaryOptions {
  /** `claudeExecutable` de la configuration (app de bureau empaquetée, #81). */
  configured?: string;
  platform: string;
  arch: string;
  /** Résout un identifiant de module à partir du dossier du SDK (lève s'il est introuvable). */
  resolve: (id: string) => string;
}

/**
 * Binaire Claude qui exécutera `/login` : celui de la configuration s'il est fourni, sinon celui du
 * paquet de plateforme du SDK, sinon `null`.
 */
export function resolveLoginBinary(options: ResolveLoginBinaryOptions): string | null {
  if (options.configured !== undefined) return options.configured;
  for (const candidate of claudeBinaryCandidates(options.platform, options.arch)) {
    try {
      return options.resolve(candidate);
    } catch {
      // Paquet absent : on essaie le suivant.
    }
  }
  return null;
}

/** Résolution réelle : à partir du dossier du paquet du SDK (les binaires y sont des dépendances). */
export function resolveFromSdk(id: string): string {
  const sdkEntry = fileURLToPath(import.meta.resolve("@anthropic-ai/claude-agent-sdk"));
  return createRequire(sdkEntry).resolve(id);
}
