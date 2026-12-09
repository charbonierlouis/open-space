// Téléchargement de l'application de bureau (#82) : quel système, quel installeur. Règles pures.

/** Un installeur par système ; sur Mac, un par architecture. */
export const DESKTOP_SYSTEMS = ["mac-arm64", "mac-x64", "windows", "linux"] as const;
export type DesktopSystem = (typeof DESKTOP_SYSTEMS)[number];

/** Système de l'utilisateur : un des installeurs, un mobile (pas d'application) ou inconnu. */
export type Platform = DesktopSystem | "mobile" | "unknown";

/** Ce que le navigateur dit de lui-même. `architecture` : « arm » ou « x86 » (`userAgentData`). */
export interface PlatformSignals {
  userAgent: string;
  architecture?: string | null;
  maxTouchPoints?: number;
}

/** Liste fermée : toute autre valeur est refusée. */
export function parseDesktopSystem(value: string | null | undefined): DesktopSystem | null {
  return DESKTOP_SYSTEMS.find((system) => system === value) ?? null;
}

/**
 * Détecte le système. Les mobiles passent en premier (le user agent d'Android contient « Linux »,
 * celui d'iPhone « Mac OS X »). Sur Mac, le navigateur ne dit pas toujours l'architecture : sans
 * information, Apple Silicon (les Mac Intel ne sont plus vendus).
 */
export function detectPlatform(signals: PlatformSignals): Platform {
  const { userAgent, architecture, maxTouchPoints = 0 } = signals;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return "mobile";
  if (/Windows/i.test(userAgent)) return "windows";
  if (/Macintosh|Mac OS X/i.test(userAgent)) {
    // Un iPad se présente comme un Mac, mais il a un écran tactile.
    if (maxTouchPoints > 1) return "mobile";
    return architecture === "x86" ? "mac-x64" : "mac-arm64";
  }
  if (/Linux|X11/i.test(userAgent)) return "linux";
  return "unknown";
}

export type DownloadOffer =
  /** Un téléchargement principal, les autres systèmes en secondaire. */
  | { kind: "download"; primary: DesktopSystem; others: DesktopSystem[] }
  /** Système inconnu : tous les téléchargements, sans en imposer un. */
  | { kind: "choose"; options: DesktopSystem[] }
  /** Mobile : pas d'application, rien à télécharger. */
  | { kind: "mobile" };

export function downloadOffer(platform: Platform): DownloadOffer {
  if (platform === "mobile") return { kind: "mobile" };
  if (platform === "unknown") return { kind: "choose", options: [...DESKTOP_SYSTEMS] };
  return {
    kind: "download",
    primary: platform,
    others: DESKTOP_SYSTEMS.filter((system) => system !== platform),
  };
}

/** Fichier d'une Release (nom et adresse de téléchargement). */
export interface ReleaseAsset {
  name: string;
  url: string;
}

/** Premier fichier dont le nom correspond au motif (les noms portent la version). */
export function selectAsset(assets: readonly ReleaseAsset[], pattern: RegExp): ReleaseAsset | null {
  return assets.find((asset) => pattern.test(asset.name)) ?? null;
}
