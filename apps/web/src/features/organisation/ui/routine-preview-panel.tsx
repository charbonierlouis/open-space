"use client";

import { COMPUTER_NOTICE } from "./routine-list-view";
import type { RoutinePreview } from "./routine-form-view";

/**
 * Aperçu pendant le réglage : le résumé du planning, « vers 8:00 », les prochaines exécutions (celles
 * du domaine), l'estimation de coût et l'alerte au-delà d'une exécution par heure. Une région vocale
 * polie annonce les changements sans interrompre la saisie.
 */
export function RoutinePreviewPanel({
  preview,
  headingId,
}: {
  preview: RoutinePreview;
  headingId: string;
}) {
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-2xl bg-[#F5F3EF] p-3 text-sm"
    >
      <h3 id={headingId} className="font-bold">
        Prochaines exécutions
      </h3>
      <div aria-live="polite" className="flex flex-col gap-2">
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
            <ol className="flex list-decimal flex-col gap-0.5 pl-5">
              {preview.runs.map((run) => (
                <li key={run.at}>{run.label}</li>
              ))}
              {preview.runs.length === 0 && (
                <li className="list-none">Aucune exécution à venir.</li>
              )}
            </ol>
            <p className="text-[#4B4A55]">{preview.cost.text}</p>
            {preview.cost.alert && (
              <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 font-medium text-[#78350F]">
                {preview.cost.alert}
              </p>
            )}
          </>
        )}
      </div>
      <p className="text-xs text-[#4B4A55]">{COMPUTER_NOTICE}</p>
    </section>
  );
}
