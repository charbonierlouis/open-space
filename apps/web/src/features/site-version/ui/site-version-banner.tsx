"use client";

import { useEffect, useState } from "react";
import { WatchSiteVersion } from "../application/watch-site-version";
import { BrowserVersionClock, BrowserVisibility } from "../infrastructure/browser-version-triggers";
import { DomRunningVersion } from "../infrastructure/dom-running-version";
import { HttpDeployedVersionSource } from "../infrastructure/http-deployed-version-source";
import { siteVersionBanner } from "./site-version-banner-view";

/**
 * Bandeau « Une nouvelle version d'Open Space est disponible » : onglet resté ouvert après un
 * déploiement, ou refus de l'assistant pour page trop ancienne (`refusedByAssistant`, fourni par
 * la coque qui connaît l'état de la connexion).
 */
export function SiteVersionBanner({ refusedByAssistant }: { refusedByAssistant: boolean }) {
  const [newVersionDetected, setNewVersionDetected] = useState(false);

  useEffect(() => {
    const watch = new WatchSiteVersion(
      new HttpDeployedVersionSource(),
      new DomRunningVersion(),
      new BrowserVersionClock(),
      new BrowserVisibility(),
    );
    return watch.start(setNewVersionDetected);
  }, []);

  const banner = siteVersionBanner({ newVersionDetected, refusedByAssistant });
  if (!banner) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 bg-accent px-4 py-2 text-sm font-semibold text-on-accent"
    >
      <span>{banner.message}</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-11 rounded-2xl bg-surface px-4 font-bold text-accent hover:bg-surface2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
      >
        {banner.actionLabel}
      </button>
    </div>
  );
}
