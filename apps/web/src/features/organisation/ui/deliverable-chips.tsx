"use client";

import { useId, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { Id } from "@open-space/shared/domain";
import { deliverableChips, deliverablesHeading } from "./deliverable-gallery-view";
import { DeliverablePreviewDialog } from "./deliverable-preview-dialog";
import { useDeliverableList } from "./use-deliverable-list";

/**
 * « Livrables · N » : les fichiers produits par une tâche, en puces cliquables sous son résultat. Un
 * clic ouvre l'aperçu plein écran. Rien ne s'affiche sans livrable (ni en cas d'échec : le résultat
 * de la tâche reste lisible).
 */
export function DeliverableChips({ taskId }: { taskId: Id }) {
  const uid = useId();
  const { state } = useDeliverableList({ taskId, limit: 50 });
  const [openId, setOpenId] = useState<string | null>(null);
  if (state.status !== "ready" || state.deliverables.length === 0) return null;
  const chips = deliverableChips(state.deliverables);
  return (
    <section aria-labelledby={`${uid}-deliverables`} className="flex flex-col gap-2">
      <h3 id={`${uid}-deliverables`} className="text-sm font-bold">
        {deliverablesHeading(chips.length)}
      </h3>
      <ul className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <li key={chip.id}>
            <button
              type="button"
              aria-label={chip.description}
              aria-haspopup="dialog"
              onClick={() => setOpenId(chip.id)}
              className={`min-h-11 max-w-full truncate rounded-full border border-[#C7D2FE] bg-[#EEF2FF] px-4 text-sm font-bold text-[#312E81] hover:bg-[#E0E7FF] ${FOCUS_RING}`}
            >
              {chip.label}
            </button>
          </li>
        ))}
      </ul>
      {openId !== null && (
        <DeliverablePreviewDialog
          deliverables={state.deliverables}
          selectedId={openId}
          onSelect={setOpenId}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}
