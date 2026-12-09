import type { LatestReleaseSource } from "../application/ports";
import type { ReleaseAsset } from "../domain/desktop-download";

/** Au-delà, GitHub est jugé indisponible : l'utilisateur est renvoyé vers la page de la Release. */
const TIMEOUT_MS = 3_000;

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Fichiers de la dernière Release, lus sur l'API publique de GitHub (sans jeton). Échoue si indisponible. */
export class GithubLatestRelease implements LatestReleaseSource {
  constructor(
    private readonly fetchImpl: FetchLike,
    private readonly apiUrl: string,
  ) {}

  async assets(): Promise<readonly ReleaseAsset[]> {
    const response = await this.fetchImpl(this.apiUrl, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`GitHub a répondu ${response.status}`);
    const body: unknown = await response.json();
    return parseAssets(body);
  }
}

function parseAssets(body: unknown): ReleaseAsset[] {
  const assets = (body as { assets?: unknown } | null)?.assets;
  if (!Array.isArray(assets)) throw new Error("Réponse GitHub inattendue : pas de Release");
  return assets.flatMap((asset: unknown) => {
    const { name, browser_download_url: url } = (asset ?? {}) as Record<string, unknown>;
    return typeof name === "string" && typeof url === "string" ? [{ name, url }] : [];
  });
}
