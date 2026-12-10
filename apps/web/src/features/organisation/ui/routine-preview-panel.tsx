"use client";

import { GRANULARITY_NOTE } from "./routine-list-view";
import { previewAnnouncement, type RoutinePreview } from "./routine-form-view";
import { useDebounced } from "./use-debounced";

/** Délai avant d'annoncer l'aperçu : on attend la fin de la saisie. */
const ANNOUNCE_DELAY_MS = 900;

/**
 * Aperçu pendant le réglage : le résumé du planning, « vers 8:00 », les prochaines exécutions (celles
 * du domaine), l'estimation de coût et l'alerte au-delà d'une exécution par heure. Seule une phrase
 * (le résumé et la prochaine exécution) est annoncée aux lecteurs d'écran, après un délai : la liste
 * n'est pas relue à chaque frappe.
 */
export function RoutinePreviewPanel({
  preview,
  headingId,
}: {
  preview: RoutinePreview;
  headingId: string;
}) {
  const announcement = useDebounced(previewAnnouncement(preview), ANNOUNCE_DELAY_MS);
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-2xl bg-[#F5F3EF] p-3 text-sm"
    >
      <h3 id={headingId} className="font-bold">
        Prochaines fois
      </h3>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div className="flex flex-col gap-2">
        {preview.status === "incomplete" ? (
          <p className="text-[#4B4A55]">{preview.message}</p>
        ) : (
          <>
            <p className="font-semibold">
              {preview.summary}
              {preview.approximateTime && (
                <span className="font-normal text-[#4B4A55]"> · {preview.approximateTime}</span>
              )}
            </p>
            {preview.runs.length === 0 ? (
              <p>Aucune exécution à venir.</p>
            ) : (
              <ol className="flex list-decimal flex-col gap-0.5 pl-5">
                {preview.runs.map((run) => (
                  <li key={run.at}>{run.label}</li>
                ))}
              </ol>
            )}
            <p className="text-[#4B4A55]">{preview.cost.text}</p>
            {preview.cost.alert && (
              <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 font-medium text-[#78350F]">
                {preview.cost.alert}
              </p>
            )}
          </>
        )}
      </div>
      <p className="text-xs text-[#4B4A55]">{GRANULARITY_NOTE}</p>
    </section>
  );
}
