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

/** Jauge « Utilisation Claude » : ouvre « Ma journée ». */
export function DayGauge({ onOpenDay }: { onOpenDay: MouseEventHandler<HTMLButtonElement> }) {
  const { usage, linked } = useLiveWork();
  const now = useDayClock();
  const view = gaugeView({
    linked,
    negotiatedVersion: usage.negotiatedVersion,
    usage: usage.state.usage,
    now,
  });
  return <UsageGauge view={view} onClick={onOpenDay} />;
}

/**
 * Chiffres de la carte « Ma journée » : heure, agents au travail et tâches finies aujourd'hui (avec « +1 »).
 * Sous 640 px, les tâches finies ne tiennent pas : « Ma journée » les porte.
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
        className="flex items-center gap-4 text-sm font-medium whitespace-nowrap text-ink max-sm:gap-2"
      >
        <li className="font-mono">{bar.time}</li>
        <li className="flex items-center gap-2" aria-label={bar.working.label}>
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${day.working > 0 ? "bg-success" : "bg-line-strong"}`}
          />
          <span aria-hidden="true">{bar.working.text}</span>
        </li>
        <li
          className="relative flex items-center gap-1.5 max-sm:hidden"
          aria-label={bar.finished.label}
        >
          <CheckIcon className="size-4 text-success" />
          <span aria-hidden="true">{bar.finished.text}</span>
          {pulse > 0 && (
            <span
              aria-hidden="true"
              data-testid="plus-one"
              className="pointer-events-none absolute -top-3 -right-4 rounded-full bg-success px-1.5 py-0.5 text-[11px] font-bold text-on-accent motion-safe:animate-plus-one"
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
