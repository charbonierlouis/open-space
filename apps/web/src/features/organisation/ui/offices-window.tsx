"use client";

import { BUTTON } from "@/shared/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectCatalogue } from "../application/project-catalogue";
import { BreakRoomSection } from "./break-room-section";
import { OfficeCard } from "./office-card";
import { OfficeGuidelinesPanel } from "./office-guidelines-panel";
import { guidelinesHeading, vanishedOfficeMessage } from "./office-guidelines-view";
import { routinesRemovedByOfficeClosure } from "../domain/routine-removal";
import { removalNotice } from "./routine-removal-view";
import { useRoutines } from "./use-routines";
import { toOfficeCards } from "./office-cards-view";
import { useOrganisation } from "./organisation-provider";
import { UNAVAILABLE_DETAIL, UNAVAILABLE_TITLE } from "./organisation-view";

/**
 * Contenu de la fenêtre « Mes bureaux » : une carte par bureau et le bouton « Ouvrir un bureau »
 * (qui ouvre « Construire une pièce »). « Y aller » cible le bureau dans la scène et ferme la fenêtre.
 */
export function OfficesWindow({
  onBuild,
  onGoTo,
  onBusyChange,
  projectCatalogue = null,
  linked = false,
  onHeadingChange,
  onDirtyChange,
  closeAttempt = 0,
}: {
  /** Projets de l'ordinateur relié, pour « Choisir un projet » (#138). */
  projectCatalogue?: ProjectCatalogue | null;
  linked?: boolean;
  /** Ouvre la fenêtre « Construire une pièce ». */
  onBuild: () => void;
  /** Un bureau est ciblé (« Y aller ») : la fenêtre se ferme, la caméra s'y pose. */
  onGoTo: () => void;
  /** Une carte enregistre une action : la fenêtre ne doit pas se fermer avant son résultat. */
  onBusyChange?: (busy: boolean) => void;
  /** La vue « Consignes » (#445) donne son titre à la fenêtre ; `null` : celui de « Mes bureaux ». */
  onHeadingChange?: (heading: { title: string; subtitle: string } | null) => void;
  /** Une consigne saisie n'est pas enregistrée : la fermeture est à retenir. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Compteur des fermetures retenues. */
  closeAttempt?: number;
}) {
  const { status, offices, agentsByOffice, focusOffice, updateOffice, closeOffice, reload } =
    useOrganisation();
  const newButton = useRef<HTMLButtonElement>(null);
  const cards = toOfficeCards(offices, agentsByOffice);
  const { state: routinesState, retry: reloadRoutines } = useRoutines();
  const knownAgents = Object.values(agentsByOffice)
    .flat()
    .map((agent) => ({ id: agent.id, officeId: agent.officeId }));
  // Échec d'une action dont la carte a disparu : affiché ici, la fenêtre survit à la carte.
  const [actionFailure, setActionFailure] = useState<string | null>(null);
  // Cartes en cours d'enregistrement (une seule en pratique) : la fenêtre ne se ferme pas avant la fin.
  const busyCards = useRef(new Set<string>());
  const busyChange = useRef(onBusyChange);
  useEffect(() => {
    busyChange.current = onBusyChange;
  });
  const cardBusy = useCallback((id: string, busy: boolean) => {
    if (busy) busyCards.current.add(id);
    else busyCards.current.delete(id);
    busyChange.current?.(busyCards.current.size > 0);
  }, []);

  // Bureau dont la vue « Consignes » est ouverte, avec son nom (annoncé s'il disparaît).
  const [viewing, setViewing] = useState<{ id: string; name: string } | null>(null);
  const viewed = viewing ? offices.find((office) => office.id === viewing.id) : undefined;
  // Dernier état connu du bureau affiché : la vue (et sa saisie) reste montée pendant un
  // rechargement ou une panne, qui peuvent vider les bureaux.
  const [shown, setShown] = useState<typeof viewed>(undefined);
  if (status === "ready" && viewed && viewed !== shown) setShown(viewed);
  const kept = viewing && shown?.id === viewing.id ? shown : undefined;
  const panelOffice = status === "ready" ? viewed : kept;
  const [draftDirty, setDraftDirty] = useState(false);
  // Au retour à la liste : le bouton à focaliser.
  const returnTo = useRef<{ officeId: string | null } | null>(null);
  const root = useRef<HTMLElement>(null);
  const [vanishedCount, setVanishedCount] = useState(0);
  useEffect(() => {
    if (vanishedCount > 0) newButton.current?.focus();
  }, [vanishedCount]);
  // Bureau fermé ailleurs pendant la vue : retour à la liste (ajustement pendant le rendu).
  const vanished = viewing !== null && status === "ready" && !viewed;
  if (vanished) {
    setViewing(null);
    setVanishedCount((count) => count + 1);
    setActionFailure(vanishedOfficeMessage(viewing.name));
  }
  const viewedName = panelOffice?.name;
  useEffect(() => {
    if (viewedName === undefined) return;
    onHeadingChange?.(guidelinesHeading(viewedName));
    return () => onHeadingChange?.(null);
  }, [viewedName, onHeadingChange]);
  useEffect(() => {
    if (viewing !== null) return;
    const target = returnTo.current;
    if (!target) return;
    returnTo.current = null;
    const button = [
      ...(root.current?.querySelectorAll<HTMLElement>("[data-guidelines]") ?? []),
    ].find((element) => element.dataset.guidelines === target.officeId);
    (button ?? newButton.current)?.focus();
  }, [viewing]);
  const guidelinesBusy = useCallback((busy: boolean) => cardBusy("guidelines", busy), [cardBusy]);
  const reportDirty = useCallback(
    (dirty: boolean) => {
      setDraftDirty(dirty);
      onDirtyChange?.(dirty);
    },
    [onDirtyChange],
  );

  const statusNotice = (
    <>
      {status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement des bureaux…
        </p>
      )}

      {status === "unavailable" && (
        <div role="status" className="text-sm">
          <p className="font-medium text-warning">{UNAVAILABLE_TITLE}</p>
          <p className="mt-1 text-xs text-muted">{UNAVAILABLE_DETAIL}</p>
          <button type="button" onClick={reload} className={`${BUTTON.secondary} mt-2`}>
            Réessayer
          </button>
        </div>
      )}
    </>
  );

  if (viewing && panelOffice) {
    return (
      <div className="flex flex-col gap-3">
        {statusNotice}
        {/* Masquée sans saisie ; avec une saisie, elle reste lisible et annulable. */}
        <div hidden={status !== "ready" && !draftDirty}>
          <OfficeGuidelinesPanel
            key={panelOffice.id}
            office={panelOffice}
            closeAttempt={closeAttempt}
            onBusyChange={guidelinesBusy}
            onDirtyChange={reportDirty}
            onBack={() => {
              returnTo.current = { officeId: panelOffice.id };
              setViewing(null);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <section ref={root} aria-label="Mes bureaux" className="flex flex-col gap-4 text-left">
      {actionFailure && (
        <p role="alert" className="text-sm font-medium text-danger">
          {actionFailure}
        </p>
      )}

      {statusNotice}

      {status === "ready" && (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {cards.map((card) => (
            <li key={card.id}>
              <OfficeCard
                card={card}
                projectCatalogue={projectCatalogue}
                linked={linked}
                occupantColors={(agentsByOffice[card.id] ?? []).map(
                  (agent) => agent.appearance.color,
                )}
                onGoTo={() => {
                  focusOffice(card.id);
                  onGoTo();
                }}
                onOpenGuidelines={() => {
                  setActionFailure(null);
                  setViewing({ id: card.id, name: card.name });
                }}
                onUpdate={(changes) => updateOffice(card.id, changes)}
                onClose={() => closeOffice(card.id)}
                closeNotice={removalNotice(
                  routinesRemovedByOfficeClosure(
                    routinesState.status === "ready" ? routinesState.routines : [],
                    card.id,
                    knownAgents,
                  ),
                )}
                onClosed={() => {
                  // Les routines du bureau sont parties avec lui : la liste (et le compteur) sont relus.
                  reloadRoutines();
                  newButton.current?.focus();
                }}
                onVanished={() => newButton.current?.focus()}
                onActionFailed={setActionFailure}
                onBusyChange={(busy) => cardBusy(card.id, busy)}
              />
            </li>
          ))}
        </ul>
      )}

      {status === "ready" && (
        <BreakRoomSection onBusyChange={(busy) => cardBusy("break-room", busy)} />
      )}

      {/* « Ouvrir un bureau » (maquette) : en bas à droite, pleine largeur sur mobile. */}
      <div className="flex justify-end">
        <button
          ref={newButton}
          type="button"
          disabled={status !== "ready"}
          onClick={onBuild}
          className={`${BUTTON.primary} max-sm:w-full`}
        >
          Ouvrir un bureau
        </button>
      </div>
    </section>
  );
}
