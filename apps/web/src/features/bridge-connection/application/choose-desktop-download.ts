import { detectPlatform, downloadOffer, type DownloadOffer } from "../domain/desktop-download";
import type { PlatformProbe } from "./ports";

/** Cas d'usage : le téléchargement à proposer, selon le navigateur de l'utilisateur (#82). */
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
