"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LinkOutcome } from "../application/pair-with-link";
import { pairWithLinkOnce } from "./compose-link-computer";
import { DownloadApp } from "./download-app";
import { APP_ENTRY_HREF, linkComputerView, type LinkTone } from "./link-computer-view";

const TONE_DOT: Record<LinkTone, string> = {
  ok: "bg-emerald-500",
  pending: "bg-amber-500 motion-safe:animate-pulse",
  problem: "bg-red-500",
};

/** Délai avant d'afficher « Liaison en cours » : une liaison réelle dure plus, l'absence de lien presque rien. */
const PENDING_DELAY_MS = 400;

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]";

/**
 * Page de liaison automatique : relie l'ordinateur à partir du lien de l'application de bureau,
 * puis ouvre Open Space. Ne contient aucune règle (libellés : `link-computer-view`).
 *
 * Le fragment est effacé de l'URL avant le script de Clerk : les effets s'exécutent des enfants
 * vers les parents, donc celui de `LinkComputer` passe avant celui de `ClerkProvider` (parent dans
 * `AuthRoot`). « Saisir un code » mène à `APP_ENTRY_HREF` (la connexion, qui renvoie vers `/` : la
 * landing page y attend un visiteur sans session), où le guide de connexion s'ouvre seul : l'onglet
 * n'a pas de token (sinon la liaison aurait abouti).
 */
export function LinkComputer() {
  const router = useRouter();
  const [stage, setStage] = useState<"pending" | LinkOutcome>("pending");
  const [pendingShown, setPendingShown] = useState(false);

  useEffect(() => {
    let active = true;
    void pairWithLinkOnce().then((outcome) => {
      if (active) setStage(outcome);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // Sans lien (page ouverte à la main), la réponse est immédiate : pas de « Liaison… en cours » qui clignote.
    const timer = setTimeout(() => setPendingShown(true), PENDING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Le token est enregistré : l'application se connecte avec lui. Sans session (autre navigateur
    // que celui de l'inscription), la connexion passe d'abord, puis renvoie vers `/`.
    if (stage === "paired") router.replace(APP_ENTRY_HREF);
  }, [stage, router]);

  // Pas de lien de liaison (page ouverte à la main) : on propose de télécharger l'application (#82).
  if (stage === "no_invitation") return <DownloadApp />;

  const view = linkComputerView(stage);
  const showMessage = stage !== "pending" || pendingShown;

  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-[#2E2A45] px-4 py-10">
      <section
        aria-labelledby="link-computer-title"
        className="flex w-full max-w-md flex-col gap-4 rounded-3xl bg-white p-8 text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)]"
      >
        <h1 id="link-computer-title" className="text-2xl font-bold">
          {view.title}
        </h1>
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          {showMessage && (
            <p className="flex items-start gap-2 text-base font-semibold">
              <span
                aria-hidden="true"
                className={`mt-2 size-2.5 shrink-0 rounded-full ${TONE_DOT[view.tone]}`}
              />
              <span>{view.message}</span>
            </p>
          )}
          {showMessage && view.hint && <p className="text-sm text-[#3F3E4A]">{view.hint}</p>}
        </div>
        {view.action !== "none" && (
          <div>
            <Link
              href={view.actionHref}
              className={`inline-flex min-h-11 items-center rounded-2xl bg-[#4F46E5] px-5 text-sm font-bold text-white hover:bg-[#4338CA] ${focusRing}`}
            >
              {view.actionLabel}
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
