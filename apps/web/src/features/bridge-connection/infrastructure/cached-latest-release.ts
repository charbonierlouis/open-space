import { cacheLife } from "next/cache";
import type { LatestReleaseSource } from "../application/ports";
import type { ReleaseAsset } from "../domain/desktop-download";
import { DESKTOP_RELEASES } from "./desktop-downloads.config";
import { GithubLatestRelease } from "./github-latest-release";

/**
 * Appel GitHub mis en cache côté serveur (~1 h) : l'API publique n'autorise que 60 appels par heure
 * et par adresse. Une erreur n'est jamais mise en cache : elle remonte et la prochaine demande réessaie.
 */
async function cachedAssets(): Promise<ReleaseAsset[]> {
  "use cache";
  cacheLife({ stale: 3600, revalidate: 3600, expire: 86_400 });
  return [...(await new GithubLatestRelease(fetch, DESKTOP_RELEASES.apiUrl).assets())];
}

export const cachedLatestRelease: LatestReleaseSource = { assets: cachedAssets };
