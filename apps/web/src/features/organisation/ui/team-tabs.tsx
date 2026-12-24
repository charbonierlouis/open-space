"use client";

import { useRef, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { moveChoice } from "./task-assign-view";

export type TeamTab = "agents" | "groups";

const ORDER: readonly TeamTab[] = ["agents", "groups"];
export const teamTabId = (uid: string, tab: TeamTab) => `${uid}-tab-${tab}`;
export const teamPanelId = (uid: string, tab: TeamTab) => `${uid}-panel-${tab}`;

/** Onglets « Agents » et « Groupes » de « Mon équipe » (#414) : flèches, Début et Fin. */
export function TeamTabs({
  uid,
  tab,
  labels,
  onChange,
}: {
  uid: string;
  tab: TeamTab;
  labels: Readonly<Record<TeamTab, string>>;
  onChange: (tab: TeamTab) => void;
}) {
  const refs = useRef<Partial<Record<TeamTab, HTMLButtonElement | null>>>({});
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") return;
    const next = moveChoice({ index: ORDER.indexOf(tab), count: ORDER.length, key: event.key });
    if (next === null) return;
    event.preventDefault();
    onChange(ORDER[next]!);
    refs.current[ORDER[next]!]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label="Mon équipe"
      onKeyDown={onKeyDown}
      className="mx-6 mb-4 flex gap-1 rounded-xl border border-line-strong bg-night p-1 max-sm:mx-5"
    >
      {ORDER.map((candidate) => {
        const selected = candidate === tab;
        return (
          <button
            key={candidate}
            ref={(element) => {
              refs.current[candidate] = element;
            }}
            type="button"
            role="tab"
            id={teamTabId(uid, candidate)}
            aria-selected={selected}
            aria-controls={selected ? teamPanelId(uid, candidate) : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(candidate)}
            className={`min-h-11 flex-1 rounded-lg px-2 text-sm font-bold ${FOCUS_RING} ${
              selected ? "bg-ink text-night" : "text-muted hover:text-ink"
            }`}
          >
            {labels[candidate]}
          </button>
        );
      })}
    </div>
  );
}
