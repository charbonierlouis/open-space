"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-focus-halo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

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
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-surface2 px-4 py-10">
      <section
        aria-labelledby="download-app-title"
        className="flex w-full max-w-md flex-col gap-5 rounded-3xl bg-surface p-6 text-ink shadow-[0_24px_64px_rgba(28,27,34,0.35)] sm:p-8"
      >
        <h1 id="download-app-title" className="text-2xl font-bold">
          Relier mon ordinateur
        </h1>

        {view?.notice && <p className="text-base font-semibold">{view.notice}</p>}

        {view?.primary && (
          <div className="flex flex-col gap-2">
            <a
              href={view.primary.href}
              className={`inline-flex min-h-12 items-center justify-center rounded-2xl bg-accent px-5 text-center text-base font-bold text-on-accent hover:bg-accent-hover ${focusRing}`}
            >
              {view.primary.label}
            </a>
            {view.primaryHint && <p className="text-sm text-ink">{view.primaryHint}</p>}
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
                    className={`inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-2 hover:text-accent ${focusRing}`}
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
              <p className="flex items-start gap-2 text-base font-semibold">
                <span
                  aria-hidden="true"
                  className={`mt-2 size-2.5 shrink-0 rounded-full ${
                    waiting.tone === "ok" ? "bg-success" : "bg-warning motion-safe:animate-pulse"
                  }`}
                />
                <span>{waiting.message}</span>
              </p>
              {waiting.hint && <p className="text-sm text-ink">{waiting.hint}</p>}
            </>
          )}
        </div>

        <p className="border-t border-line pt-4 text-sm">
          <Link
            href={DEVELOPER_LINK.href}
            className={`inline-flex min-h-11 items-center text-muted underline underline-offset-2 hover:text-ink ${focusRing}`}
          >
            {DEVELOPER_LINK.label}
          </Link>
        </p>
      </section>
    </main>
  );
}
