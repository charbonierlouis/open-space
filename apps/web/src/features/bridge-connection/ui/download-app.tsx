"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { DownloadOffer } from "../domain/desktop-download";
import { composeDownloadApp } from "./compose-download-app";
import { DESKTOP_DOWNLOAD_URLS } from "../infrastructure/desktop-downloads.config";
import {
  DEVELOPER_LINK,
  downloadScreenView,
  shouldWatchForBridge,
  waitingView,
  type WaitingStage,
} from "./download-screen-view";
import { LinkPage, LinkStatus } from "./link-page";

/**
 * Écran « Relier mon ordinateur » sans lien de liaison : télécharger l'application de bureau, puis
 * attendre qu'elle réponde (#82). Ne contient aucune règle : détection du système, choix du lien et
 * sonde de l'application sont des cas d'usage ; les libellés viennent de `download-screen-view`.
 */
export function DownloadApp() {
  const [services] = useState(composeDownloadApp);
  const [offer, setOffer] = useState<DownloadOffer | null>(null);
  const [stage, setStage] = useState<WaitingStage>("searching");

  useEffect(() => {
    let active = true;
    void services.chooseDesktopDownload.execute().then((next) => {
      if (active) setOffer(next);
    });
    return () => {
      active = false;
    };
  }, [services]);

  // Pas de sonde avant de connaître l'offre, ni sur mobile (voir `shouldWatchForBridge`).
  const watching = shouldWatchForBridge(offer);
  useEffect(() => {
    if (!watching) return;
    // Un onglet relié ailleurs (l'application a ouvert Open Space) l'emporte sur la détection.
    const stopLinked = services.linkedSignal.onPaired(() => setStage("linked"));
    const stopDetect = services.detectBridge.watch(() =>
      setStage((current) => (current === "linked" ? current : "detected")),
    );
    return () => {
      stopLinked();
      stopDetect();
    };
  }, [services, watching]);

  const view = offer ? downloadScreenView(offer, DESKTOP_DOWNLOAD_URLS) : null;
  const waiting = waitingView(stage, offer?.kind === "download" ? offer.primary : null);

  return (
    <LinkPage titleId="download-app-title" title="Relier mon ordinateur">
      {view?.notice && <p className="text-base font-semibold">{view.notice}</p>}

      {view?.primary && (
        <div className="flex flex-col gap-2">
          <a href={view.primary.href} className={`${BUTTON.primary} hover:bg-accent-hover`}>
            {view.primary.label}
          </a>
          {view.primaryHint && <p className="text-sm text-muted">{view.primaryHint}</p>}
        </div>
      )}

      {view && view.others.length > 0 && (
        <nav aria-label={view.othersTitle} className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink">{view.othersTitle}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {view.others.map((other) => (
              <li key={other.href}>
                <a
                  href={other.href}
                  className={`inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-2 ${FOCUS_RING}`}
                >
                  {other.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {view && view.steps.length > 0 && (
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-ink">
          {view.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}

      {/* Région présente dès le départ (vide) : les lecteurs d'écran annoncent ce qu'on y met ensuite. */}
      <div role="status" aria-live="polite" className="flex flex-col gap-1">
        {watching && (
          <>
            <LinkStatus tone={waiting.tone === "ok" ? "ok" : "pending"} message={waiting.message} />
            {waiting.hint && <p className="text-sm text-muted">{waiting.hint}</p>}
          </>
        )}
      </div>

      <p className="border-t border-line pt-4 text-sm">
        <Link
          href={DEVELOPER_LINK.href}
          className={`inline-flex min-h-11 items-center text-muted underline underline-offset-2 hover:text-ink ${FOCUS_RING}`}
        >
          {DEVELOPER_LINK.label}
        </Link>
      </p>
    </LinkPage>
  );
}
