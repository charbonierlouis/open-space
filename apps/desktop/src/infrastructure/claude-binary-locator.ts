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
