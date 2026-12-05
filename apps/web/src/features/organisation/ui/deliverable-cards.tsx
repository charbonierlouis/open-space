"use client";

import { useEffect, useMemo, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { TaskDeliverable } from "../domain/deliverable";
import { deliverableCard } from "./deliverable-gallery-view";
import { DeliverablePreviewDialog } from "./deliverable-preview-dialog";
import { useOrganisation } from "./organisation-provider";

/** « il y a 5 min » se rafraîchit chaque minute. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Noms des agents et des bureaux, pour le sous-titre des fiches (inconnus : omis). */
function useDescribe() {
  const { offices, agentsByOffice } = useOrganisation();
  return useMemo(() => {
    const officeNames = new Map(offices.map((office) => [office.id, office.name]));
    const agentNames = new Map(
      Object.values(agentsByOffice)
        .flat()
        .map((agent) => [agent.id, agent.name]),
    );
    return (deliverable: TaskDeliverable) => ({
      agentName:
        deliverable.agentId === null ? null : (agentNames.get(deliverable.agentId) ?? null),
      officeName: officeNames.get(deliverable.officeId) ?? null,
    });
  }, [offices, agentsByOffice]);
}

/**
 * Fiches des livrables (métadonnées seulement : lisibles sans ordinateur relié). Un clic ouvre
 * l'aperçu plein écran avec la liste de ces fiches. `onOpenTask` : « Ouvrir la tâche » dans l'aperçu.
 */
export function DeliverableCards({
  deliverables,
  label,
  onOpenTask,
}: {
  deliverables: readonly TaskDeliverable[];
  /** Nom de la liste, pour les lecteurs d'écran. */
  label: string;
  onOpenTask?: (taskId: string) => void;
}) {
  const describe = useDescribe();
  const now = useNow();
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <>
      <ul aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
        {deliverables.map((deliverable) => {
          const card = deliverableCard(deliverable, { ...describe(deliverable), now });
          return (
            <li key={card.id}>
              <button
                type="button"
                onClick={() => setOpenId(card.id)}
                aria-haspopup="dialog"
                className={`flex min-h-11 w-full flex-col gap-1 rounded-2xl border border-[#E6E3DC] bg-white p-3 text-left hover:bg-[#FAF9F6] ${FOCUS_RING}`}
              >
                <span className="flex items-center gap-2">
                  <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-xs font-extrabold text-[#312E81]">
                    {card.kindLabel}
                  </span>
                  <span className="text-xs text-[#4B4A55]">{card.sizeLabel}</span>
                </span>
                <span className="text-sm font-bold break-words">{card.title}</span>
                <span className="font-mono text-xs break-all text-[#4B4A55]">{card.path}</span>
                <span className="text-xs text-[#4B4A55]">{card.meta}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {openId !== null && (
        <DeliverablePreviewDialog
          deliverables={deliverables}
          selectedId={openId}
          onSelect={setOpenId}
          {...(onOpenTask && { onOpenTask })}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}
