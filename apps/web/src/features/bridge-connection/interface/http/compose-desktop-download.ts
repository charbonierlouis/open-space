import { ResolveDesktopDownload } from "../../application/resolve-desktop-download";
import { cachedLatestRelease } from "../../infrastructure/cached-latest-release";
import { DESKTOP_RELEASES } from "../../infrastructure/desktop-downloads.config";
import { getDesktopDownload } from "./desktop-download-handler";

/** Racine de composition de `GET /api/desktop/download` : dernière Release GitHub, mise en cache. */
export function desktopDownloadResponse(request: Request): Promise<Response> {
  return getDesktopDownload(
    request,
    new ResolveDesktopDownload(
      cachedLatestRelease,
      DESKTOP_RELEASES.patterns,
      DESKTOP_RELEASES.fallbackUrl,
    ),
  );
}
