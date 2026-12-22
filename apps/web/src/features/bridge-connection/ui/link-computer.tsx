"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LinkOutcome } from "../application/pair-with-link";
import { BUTTON } from "@/shared/ui/button";
import { pairWithLinkOnce } from "./compose-link-computer";
import { DownloadApp } from "./download-app";
import { APP_ENTRY_HREF, linkComputerView } from "./link-computer-view";
import { LinkPage, LinkStatus } from "./link-page";

/** Délai avant d'afficher « Liaison en cours » : une liaison réelle dure plus, l'absence de lien presque rien. */
const PENDING_DELAY_MS = 400;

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
    <LinkPage titleId="link-computer-title" title={view.title}>
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        {showMessage && <LinkStatus tone={view.tone} message={view.message} />}
        {showMessage && view.hint && <p className="text-sm text-muted">{view.hint}</p>}
      </div>
      {view.action !== "none" && (
        <Link href={view.actionHref} className={`${BUTTON.primary} hover:bg-accent-hover`}>
          {view.actionLabel}
        </Link>
      )}
    </LinkPage>
  );
}
