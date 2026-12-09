import {
  downloadOffer,
  detectPlatform,
  selectAsset,
  type DesktopSystem,
  type DownloadOffer,
} from "../domain/desktop-download";
import type { LatestReleaseSource, PlatformProbe } from "./ports";

/**
 * Cas d'usage : adresse de l'installeur d'un système dans la dernière Release (#82). Les noms des
 * fichiers portent la version : on les reconnaît par motif. Quoi qu'il arrive (source en panne,
 * installeur absent), l'utilisateur est renvoyé vers la page de la dernière Release.
 */
export class ResolveDesktopDownload {
  constructor(
    private readonly releases: LatestReleaseSource,
    private readonly patterns: Readonly<Record<DesktopSystem, RegExp>>,
    private readonly fallbackUrl: string,
  ) {}

  async execute(system: DesktopSystem): Promise<string> {
    try {
      const assets = await this.releases.assets();
      return selectAsset(assets, this.patterns[system])?.url ?? this.fallbackUrl;
    } catch {
      return this.fallbackUrl;
    }
  }
}

/** Cas d'usage : le téléchargement à proposer, selon le navigateur de l'utilisateur. */
export class ChooseDesktopDownload {
  constructor(private readonly probe: PlatformProbe) {}

  async execute(): Promise<DownloadOffer> {
    try {
      return downloadOffer(detectPlatform(await this.probe.read()));
    } catch {
      return downloadOffer("unknown");
    }
  }
}
