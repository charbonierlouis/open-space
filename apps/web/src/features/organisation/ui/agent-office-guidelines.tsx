"use client";

import { useId } from "react";
import { BUTTON } from "@/shared/ui/button";
import { CARD } from "@/shared/ui/surface";
import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import { agentOfficeGuidelines } from "./office-guidelines-view";

/** Fiche d'un agent (#445) : rappel en lecture seule des consignes de son bureau. */
export function AgentOfficeGuidelines({
  agent,
  offices,
  onOpenOffices,
}: {
  agent: Pick<Agent, "kind" | "officeId">;
  offices: readonly Office[];
  /** Ouvre « Mes bureaux », où les consignes se modifient. */
  onOpenOffices?: () => void;
}) {
  const uid = useId();
  const recall = agentOfficeGuidelines(agent, offices);
  if (!recall) return null;
  return (
    <section aria-labelledby={`${uid}-title`} className={`${CARD} flex min-w-0 flex-col gap-2`}>
      <h3 id={`${uid}-title`} className="text-sm font-bold wrap-anywhere">
        {recall.title}
      </h3>
      {recall.guidelines.length === 0 ? (
        <p className="text-sm text-muted">Ce bureau n&apos;a pas encore de consigne.</p>
      ) : (
        <>
          <p className="text-xs text-muted">
            Appliquées à toutes ses tâches. Elles passent avant ses consignes personnelles.
          </p>
          <ol className="flex list-inside list-decimal flex-col gap-1">
            {recall.guidelines.map((guideline) => (
              <li key={guideline.id} className="text-sm wrap-anywhere whitespace-pre-wrap">
                {guideline.text}
              </li>
            ))}
          </ol>
        </>
      )}
      {onOpenOffices && (
        <button type="button" onClick={onOpenOffices} className={`${BUTTON.discrete} self-start`}>
          Voir dans « Mes bureaux »
        </button>
      )}
    </section>
  );
}
