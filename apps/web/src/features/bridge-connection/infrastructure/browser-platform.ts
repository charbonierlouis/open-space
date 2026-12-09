import type { PlatformProbe } from "../application/ports";
import type { PlatformSignals } from "../domain/desktop-download";

/** Sous-ensemble de `navigator` utilisé ici (permet de le simuler ; `userAgentData` n'existe pas partout). */
export interface NavigatorLike {
  userAgent: string;
  maxTouchPoints?: number;
  userAgentData?: {
    getHighEntropyValues(hints: string[]): Promise<{ architecture?: string }>;
  };
}

/**
 * Système lu dans le navigateur. L'architecture (« arm » ou « x86 ») n'est donnée que par
 * `userAgentData` (Chrome, Edge) ; Safari et Firefox ne la donnent pas : elle reste `null`.
 */
export class BrowserPlatformProbe implements PlatformProbe {
  constructor(private readonly navigatorSource: () => NavigatorLike = () => navigator) {}

  async read(): Promise<PlatformSignals> {
    const nav = this.navigatorSource();
    return {
      userAgent: nav.userAgent,
      maxTouchPoints: nav.maxTouchPoints,
      architecture: await architectureOf(nav),
    };
  }
}

async function architectureOf(nav: NavigatorLike): Promise<string | null> {
  try {
    const values = await nav.userAgentData?.getHighEntropyValues(["architecture"]);
    return values?.architecture ?? null;
  } catch {
    return null;
  }
}
