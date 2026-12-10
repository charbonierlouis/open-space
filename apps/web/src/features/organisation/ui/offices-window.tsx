"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon } from "@/shared/ui/icons";
import type { ProjectCatalogue } from "../application/project-catalogue";
import { OfficeCard } from "./office-card";
import { routinesRemovedByOfficeClosure } from "../domain/routine-removal";
import { removalNotice } from "./routine-removal-view";
import { useRoutines } from "./use-routines";
import { toOfficeCards } from "./office-cards-view";
import { useOrganisation } from "./organisation-provider";
import { UNAVAILABLE_DETAIL, UNAVAILABLE_TITLE } from "./organisation-view";

/**
 * Contenu de la fenêtre « Mes bureaux » : une carte par bureau et la carte « Ouvrir un bureau »
 * (qui ouvre « Construire une pièce »). « Y aller » cible le bureau dans la scène et ferme la fenêtre.
 */
export function OfficesWindow({
  onBuild,
  onGoTo,
  onBusyChange,
  projectCatalogue = null,
  linked = false,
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

  return (
    <section aria-label="Mes bureaux" className="flex flex-col gap-4 text-left">
      <div className="flex justify-end">
        <button
          ref={newButton}
          type="button"
          disabled={status !== "ready"}
          onClick={onBuild}
          className={`flex min-h-11 items-center gap-2 rounded-2xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          <PlusIcon className="size-4" />
          Nouveau bureau
        </button>
      </div>

      {actionFailure && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {actionFailure}
        </p>
      )}

      {status === "loading" && (
        <p role="status" className="text-sm text-[#5B5A66]">
          Chargement des bureaux…
        </p>
      )}

      {status === "unavailable" && (
        <div role="status" className="text-sm">
          <p className="font-medium text-amber-800">{UNAVAILABLE_TITLE}</p>
          <p className="mt-1 text-xs text-[#5B5A66]">{UNAVAILABLE_DETAIL}</p>
          <button
            type="button"
            onClick={reload}
            className={`mt-2 min-h-11 rounded-xl border border-[#D4D4DE] px-4 py-2 text-sm font-bold hover:bg-zinc-100 ${FOCUS_RING}`}
          >
            Réessayer
          </button>
        </div>
      )}

      {status === "ready" && (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
          <li>
            <button
              type="button"
              onClick={onBuild}
              className={`flex h-full min-h-[18rem] w-full flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-[#B8B8C6] p-4 text-center text-[#4338CA] hover:bg-[#EEF2FF] ${FOCUS_RING}`}
            >
              <span
                aria-hidden="true"
                className="flex size-12 items-center justify-center rounded-2xl bg-[#E0E7FF]"
              >
                <PlusIcon />
              </span>
              <span className="text-lg font-bold">Ouvrir un bureau</span>
              <span className="text-sm text-[#5B5A66]">Construire une nouvelle pièce</span>
            </button>
          </li>
        </ul>
      )}
    </section>
  );
}
