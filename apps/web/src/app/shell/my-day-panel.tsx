"use client";

import { useId } from "react";
import { UsageSection } from "@/features/claude-usage/ui/usage-section";
import { panelUsageView } from "@/features/claude-usage/ui/usage-view";
import { DayFigures } from "@/features/my-day/ui/day-figures";
import { dayPanelView } from "@/features/my-day/ui/day-view";
import { useLiveWork } from "../live-work-provider";
import { useDayClock, useMyDay } from "../my-day-provider";

/**
 * Panneau « Ma journée » : utilisation de Claude (session et semaine), trois chiffres du jour et
 * « Qui a le plus travaillé aujourd'hui ». Seul endroit qui réunit l'utilisation de Claude et le
 * résumé de la journée (deux contextes qui s'ignorent).
 */
export function MyDayPanel() {
  const { usage, linked } = useLiveWork();
  const day = useMyDay();
  const now = useDayClock();
  const uid = useId();
  const usageView = panelUsageView({
    linked,
    negotiatedVersion: usage.negotiatedVersion,
    usage: usage.state.usage,
    now,
  });
  const dayView = dayPanelView({
    summary: day.state.summary,
    names: day.names,
    working: day.working,
    partial: day.state.partial,
  });
  return (
    <div className="flex flex-col gap-6">
      <DayFigures
        view={dayView}
        figuresHeadingId={`${uid}-figures`}
        rankingHeadingId={`${uid}-ranking`}
      >
        <UsageSection view={usageView} headingId={`${uid}-usage`} />
      </DayFigures>
      {dayView.partialNotice && <p className="text-sm text-muted">{dayView.partialNotice}</p>}
      {day.state.status === "unavailable" && (
        <p className="text-sm text-muted">
          Le journal d&apos;activité n&apos;a pas pu être lu : les chiffres du jour peuvent être en
          retard.
        </p>
      )}
    </div>
  );
}
