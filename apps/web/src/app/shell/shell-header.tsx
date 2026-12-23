"use client";

import type { MouseEventHandler, ReactNode } from "react";
import { ClaudeLoginHeaderButton } from "@/features/bridge-connection/ui/claude-login-panel";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { BuildingIcon } from "@/shared/ui/icons";
import { FLOATING_SURFACE } from "@/shared/ui/nav-tab";
import { DayAnnouncer, DayGauge, DayStats } from "./day-bar";

/**
 * En-tête : nom de l'entreprise (porte le titre de la page) et carte « Ma journée » (heure, agents au
 * travail, tâches finies, utilisation de Claude). Sous 1024 px, la carte passe sur une seconde rangée et
 * la première accueille « Ordinateur relié », « Réglages » et « Mon compte » (`system`).
 */
export function ShellHeader({
  onOpenDay,
  questions,
  system,
}: {
  /** Jauge « Utilisation Claude » (#15) : ouvre « Ma journée ». */
  onOpenDay: MouseEventHandler<HTMLButtonElement>;
  /** Compteur des questions en attente (#262). */
  questions?: ReactNode;
  system?: ReactNode;
}) {
  const { state: company } = useCompany();
  const companyName = company.status === "ready" ? company.company.name : "Mon entreprise";

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-20 flex flex-wrap items-center justify-between gap-2 px-3 lg:top-5 lg:px-6">
      <h1
        className={`pointer-events-auto flex h-12 min-w-0 flex-1 basis-0 items-center gap-3 rounded-[18px] pr-4 pl-2 text-lg font-bold text-ink max-sm:pl-4 lg:h-[52px] lg:flex-none lg:basis-auto ${FLOATING_SURFACE}`}
      >
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-accent text-on-accent max-sm:hidden"
        >
          <BuildingIcon className="size-5" />
        </span>
        <span className="truncate">
          <span className="sr-only">Open Space : </span>
          {companyName}
        </span>
      </h1>

      <DayAnnouncer />
      <div className="pointer-events-none flex shrink-0 items-center gap-2">
        {questions}
        <ClaudeLoginHeaderButton />
        {system}
      </div>
      <div
        className={`pointer-events-auto flex h-12 items-center justify-between gap-3 rounded-[18px] pr-1 pl-4 max-lg:w-full lg:h-[52px] ${FLOATING_SURFACE}`}
      >
        <DayStats />
        <DayGauge onOpenDay={onOpenDay} />
      </div>
    </header>
  );
}
