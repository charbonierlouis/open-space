"use client";

import { useOrganisation } from "./organisation-provider";
import { officeBadge } from "./ceo-office-badge";
import { focusedOfficeSummary } from "./organisation-view";

/**
 * Pilule flottante du bureau ciblé (clic sur une pièce de la scène) : nom, postes occupés et retour
 * à la vue d'ensemble, sans ouvrir de fenêtre. Absente en vue d'ensemble.
 */
export function FocusedOfficePill() {
  const { focusedOffice, agentsByOffice, showFloor } = useOrganisation();
  if (!focusedOffice) return null;
  const badge = officeBadge(focusedOffice);
  const agents = agentsByOffice[focusedOffice.id]?.length ?? 0;
  return (
    <section
      aria-label="Bureau ciblé"
      title={`Projet : ${focusedOffice.workingDirectory}`}
      className="flex max-w-full items-center gap-1 rounded-2xl bg-white py-1 pr-1 pl-4 text-sm shadow-[0_2px_12px_rgba(28,27,34,0.2)]"
    >
      {badge === null ? (
        <p className="min-w-0 truncate font-semibold text-[#1C1B22]">
          {focusedOfficeSummary(focusedOffice.name, agents, focusedOffice.seats)}
          <span className="sr-only">. Projet : {focusedOffice.workingDirectory}</span>
        </p>
      ) : (
        // Bureau du CEO : le badge porte déjà le nom, et remplace les actions de modification.
        <p className="min-w-0 truncate rounded-full bg-[#FEF3C7] px-3 py-1 text-sm font-bold text-[#92400E]">
          {badge}
        </p>
      )}
      <button
        type="button"
        onClick={showFloor}
        className="flex h-11 shrink-0 items-center rounded-xl px-3 font-semibold whitespace-nowrap text-[#4338CA] hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
      >
        <span aria-hidden="true">←&nbsp;</span>Vue d&apos;ensemble
      </button>
    </section>
  );
}
