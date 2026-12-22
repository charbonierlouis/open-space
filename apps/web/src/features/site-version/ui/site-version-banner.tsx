"use client";

import { useEffect, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { NoticeCard } from "@/shared/ui/notice-card";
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
    <div role="status">
      <NoticeCard tone="info" message={banner.message}>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={`min-h-11 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent hover:bg-accent-hover ${FOCUS_RING}`}
        >
          {banner.actionLabel}
        </button>
      </NoticeCard>
    </div>
  );
}
