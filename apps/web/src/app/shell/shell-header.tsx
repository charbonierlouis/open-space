"use client";

import { ClaudeLoginHeaderButton } from "@/features/bridge-connection/ui/claude-login-panel";
import { ConnectionPill } from "@/features/bridge-connection/ui/connection-pill";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { AccountMenuSlot } from "../auth/account-menu-slot";
import { BuildingIcon, GearIcon } from "@/shared/ui/icons";
import { DayAnnouncer, DayGauge, DayStats } from "./day-bar";
import { countAgents, headerSummary, teamButtonView } from "./header-summary";
import { TEAM_DRAWER_ID } from "./open-panel";
import type { MouseEventHandler, Ref, RefObject } from "react";

const surface = "bg-white shadow-[0_2px_12px_rgba(28,27,34,0.2)]";

/**
 * En-tête compact : nom de l'entreprise (porte le titre de la page), résumé des agents (« Mon équipe » tant que l'état n'est pas prêt), pastille
 * de connexion et Réglages. Le résumé n'affiche que ce qui est connu : le nombre d'agents ; c'est un
 * bouton qui ouvre « Mon équipe » (masqué sous 640 px : à 390 px il ne tient pas sans réduire le nom de
 * l'entreprise à « Mon … » ; la barre d'actions porte alors le bouton « Équipe »).
 */
export function ShellHeader({
  onOpenConnection,
  onOpenSettings,
  onOpenTeam,
  teamOpen,
  pillRef,
  accountRef,
  onOpenComputerSettings,
  onOpenWorkflows,
  onOpenDeliverables,
  onOpenTools,
  onOpenDay,
  announceConnection = true,
}: {
  pillRef?: Ref<HTMLButtonElement>;
  /** Bouton du menu du compte (le focus lui revient quand une fenêtre ouverte depuis le menu se ferme). */
  accountRef: RefObject<HTMLButtonElement | null>;
  /** « Ordinateur relié sur cet appareil : réglages » (menu du compte). */
  onOpenComputerSettings: () => void;
  /** « Mes workflows » (menu du compte) : l'entrée des petits écrans, où la barre d'actions est pleine. */
  onOpenWorkflows: () => void;
  /** « Livrables » (menu du compte) : la galerie des fichiers produits par les agents. */
  onOpenDeliverables: () => void;
  onOpenTools: () => void;
  /** Jauge « Utilisation Claude » (#15) : ouvre « Ma journée ». */
  onOpenDay: MouseEventHandler<HTMLButtonElement>;
  /** Le résumé « N agents » est le bouton qui ouvre le tiroir « Mon équipe ». */
  onOpenTeam: MouseEventHandler<HTMLButtonElement>;
  teamOpen: boolean;
  /** Faux quand une fenêtre ouverte héberge la région d'annonce de la connexion. */
  announceConnection?: boolean;
  onOpenConnection: MouseEventHandler<HTMLButtonElement>;
  onOpenSettings: MouseEventHandler<HTMLButtonElement>;
}) {
  const { status, agentsByOffice } = useOrganisation();
  const { state: company } = useCompany();
  const companyName = company.status === "ready" ? company.company.name : "Mon entreprise";
  const teamButton = teamButtonView(
    headerSummary({
      ready: status === "ready",
      agents: countAgents(agentsByOffice),
    }),
  );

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
          {companyName}
        </span>
      </h1>

      <DayAnnouncer />
      <div className="pointer-events-none flex min-w-0 items-center gap-2 max-sm:hidden">
        <DayStats />
        <button
          type="button"
          aria-label={teamButton.label}
          aria-expanded={teamOpen}
          aria-controls={TEAM_DRAWER_ID}
          onClick={onOpenTeam}
          className={`pointer-events-auto flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold text-[#1C1B22] hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] max-sm:hidden ${surface}`}
        >
          {teamButton.text}
        </button>
        <DayGauge onOpenDay={onOpenDay} />
      </div>

      <div className="pointer-events-auto flex shrink-0 items-center gap-2">
        <DayGauge onOpenDay={onOpenDay} compact />
        <ConnectionPill
          buttonRef={pillRef}
          onClick={onOpenConnection}
          announce={announceConnection}
        />
        <ClaudeLoginHeaderButton />
        <button
          type="button"
          aria-label="Réglages"
          aria-haspopup="dialog"
          onClick={onOpenSettings}
          className={`flex size-12 items-center justify-center rounded-2xl text-[#1C1B22] hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] ${surface}`}
        >
          <GearIcon />
        </button>
        <AccountMenuSlot
          onOpenComputerSettings={onOpenComputerSettings}
          onOpenWorkflows={onOpenWorkflows}
          onOpenDeliverables={onOpenDeliverables}
          onOpenTools={onOpenTools}
          triggerRef={accountRef}
        />
      </div>
    </header>
  );
}
