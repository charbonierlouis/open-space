export interface SiteVersionBanner {
  message: string;
  actionLabel: string;
}

/**
 * Bandeau « nouvelle version » : affiché quand un déploiement plus récent est détecté, ou tout de
 * suite quand l'assistant refuse la page parce qu'elle est trop ancienne (`refusedByAssistant`).
 */
export function siteVersionBanner(input: {
  newVersionDetected: boolean;
  refusedByAssistant: boolean;
}): SiteVersionBanner | null {
  if (!input.newVersionDetected && !input.refusedByAssistant) return null;
  return {
    message: "Une nouvelle version d'Open Space est disponible.",
    actionLabel: "Recharger",
  };
}
