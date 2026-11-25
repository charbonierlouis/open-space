"use client";

import { ConnectionPill } from "@/features/bridge-connection/ui/connection-pill";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { BuildingIcon, GearIcon } from "@/shared/ui/icons";
import { countAgents, headerSummary, summaryText } from "./header-summary";
import type { MouseEventHandler } from "react";

const surface = "bg-white shadow-[0_2px_12px_rgba(28,27,34,0.2)]";

/**
 * En-tête compact : nom de l'entreprise (porte le titre de la page), résumé des agents, pastille
 * de connexion et Réglages. Le résumé n'affiche que ce qui est connu : l'activité des agents
 * (« N au travail ») n'existe pas encore côté app, elle est donc omise.
 */
export function ShellHeader({
  onOpenConnection,
  onOpenSettings,
}: {
  onOpenConnection: MouseEventHandler<HTMLButtonElement>;
  onOpenSettings: MouseEventHandler<HTMLButtonElement>;
}) {
  const { status, agentsByOffice } = useOrganisation();
  const summary = headerSummary({
    ready: status === "ready",
    agents: countAgents(agentsByOffice),
    working: null,
  });

  return (
    <header className="pointer-events-none fixed inset-x-0 top-5 z-20 flex items-center justify-between gap-3 px-6 max-sm:px-3">
      <h1
        className={`pointer-events-auto flex h-12 min-w-0 items-center gap-3 rounded-2xl py-0 pr-4 pl-1.5 text-base font-bold text-[#1C1B22] ${surface}`}
      >
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#4F46E5] text-white"
        >
          <BuildingIcon className="size-5" />
        </span>
        <span className="truncate">
          <span className="sr-only">Open Space : </span>
          Mon entreprise
        </span>
      </h1>

      {summary && (
        <p
          className={`pointer-events-auto flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold text-[#1C1B22] max-sm:hidden ${surface}`}
        >
          <span className="sr-only">{summaryText(summary)}</span>
          <span aria-hidden="true" className="flex items-center gap-2">
            {summary.working && (
              <>
                <span className="size-2.5 rounded-full bg-emerald-500" />
                {summary.working}
                <span className="h-4 w-px bg-zinc-300" />
              </>
            )}
            {summary.agents}
          </span>
        </p>
      )}

      <div className="pointer-events-auto flex shrink-0 items-center gap-2">
        <ConnectionPill onClick={onOpenConnection} />
        <button
          type="button"
          aria-label="Réglages"
          aria-haspopup="dialog"
          onClick={onOpenSettings}
          className={`flex size-12 items-center justify-center rounded-2xl text-[#1C1B22] hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${surface}`}
        >
          <GearIcon />
        </button>
      </div>
    </header>
  );
}
