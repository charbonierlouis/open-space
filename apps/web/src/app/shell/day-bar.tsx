"use client";

import { useEffect, useState, type MouseEventHandler } from "react";
import { UsageGauge } from "@/features/claude-usage/ui/usage-gauge";
import { gaugeView } from "@/features/claude-usage/ui/usage-view";
import { dayBarView } from "@/features/my-day/ui/day-view";
import { CheckIcon } from "@/shared/ui/icons";
import { useLiveWork } from "../live-work-provider";
import { useDayClock, useMyDay } from "../my-day-provider";

/** Durée du « +1 » : bref, jamais bloquant. */
export const PLUS_ONE_MS = 2_500;

const surface = "bg-white shadow-[0_2px_12px_rgba(28,27,34,0.2)]";

/**
 * « +1 » bref quand une tâche se termine. Le texte reste affiché PLUS_ONE_MS même sans animation
 * (`prefers-reduced-motion` : `motion-safe:` n'anime que si le système l'autorise). L'annonce
 * vocale est une région `status` à part, qui ne parle qu'à la hausse (jamais à chaque relecture).
 */
function useCompletionPulse(celebrations: number): number {
  const [seen, setSeen] = useState(celebrations);
  const [pulse, setPulse] = useState(0);
  if (seen !== celebrations) {
    setSeen(celebrations);
    if (celebrations > seen) setPulse(celebrations - seen);
  }
  useEffect(() => {
    if (pulse === 0) return;
    const timer = setTimeout(() => setPulse(0), PLUS_ONE_MS);
    return () => clearTimeout(timer);
  }, [pulse, celebrations]);
  return pulse;
}

/**
 * Jauge « Utilisation Claude » : ouvre « Ma journée ». `compact` : pastille de l'en-tête des petits
 * écrans (sous 640 px) ; sinon la jauge complète, masquée sous 640 px.
 */
export function DayGauge({
  onOpenDay,
  compact = false,
}: {
  onOpenDay: MouseEventHandler<HTMLButtonElement>;
  compact?: boolean;
}) {
  const { usage, linked } = useLiveWork();
  const now = useDayClock();
  const view = gaugeView({
    linked,
    negotiatedVersion: usage.negotiatedVersion,
    usage: usage.state.usage,
    now,
  });
  return (
    <UsageGauge
      view={view}
      onClick={onOpenDay}
      compact={compact}
      className={compact ? "sm:hidden" : "max-sm:hidden"}
    />
  );
}

/**
 * Chiffres de la barre du haut : heure, agents au travail et tâches finies aujourd'hui (avec « +1 »).
 * Masqués sous 640 px (« Ma journée » les porte alors). Le nombre d'agents est le bouton « Mon équipe ».
 */
export function DayStats() {
  const day = useMyDay();
  const now = useDayClock();
  const bar = dayBarView({
    now,
    working: day.working,
    finishedToday: day.state.summary?.finishedToday ?? null,
  });
  const pulse = useCompletionPulse(day.state.celebrations);

  return (
    <>
      <ul
        aria-label="Ma journée"
        className={`pointer-events-auto flex h-12 items-center gap-4 rounded-full px-5 text-sm font-semibold text-[#1C1B22] max-sm:hidden ${surface}`}
      >
        <li>{bar.time}</li>
        <li className="flex items-center gap-2 max-lg:hidden" aria-label={bar.working.label}>
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${day.working > 0 ? "bg-[#12B76A]" : "bg-[#8E8EA0]"}`}
          />
          <span aria-hidden="true">{bar.working.text}</span>
        </li>
        <li className="relative flex items-center gap-1.5" aria-label={bar.finished.label}>
          <CheckIcon className="size-4 text-[#0B6B3A]" />
          <span aria-hidden="true">{bar.finished.text}</span>
          {pulse > 0 && (
            <span
              aria-hidden="true"
              data-testid="plus-one"
              className="pointer-events-none absolute -top-3 -right-4 rounded-full bg-[#0B6B3A] px-1.5 py-0.5 text-[11px] font-bold text-white motion-safe:animate-plus-one"
            >
              +{pulse}
            </span>
          )}
        </li>
      </ul>
    </>
  );
}

/**
 * Annonce vocale du « +1 » : une région `status` hors du conteneur masqué sous 640 px (sinon elle
 * disparaîtrait des lecteurs d'écran sur mobile). Ne parle qu'à la hausse, jamais à une relecture.
 */
export function DayAnnouncer() {
  const day = useMyDay();
  const pulse = useCompletionPulse(day.state.celebrations);
  const announced =
    pulse === 0
      ? ""
      : `${pulse === 1 ? "1 tâche de plus finie" : `${pulse} tâches de plus finies`} aujourd'hui`;
  return (
    <p role="status" className="sr-only">
      {announced}
    </p>
  );
}
