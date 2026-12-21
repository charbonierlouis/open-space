"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { AgentDot } from "./agent-dot";
import {
  SEARCH_THRESHOLD,
  agentLabel,
  filterAgentChoices,
  firstChoice,
  moveChoice,
  type AgentChoice,
} from "./task-assign-view";

/**
 * Liste des agents d'un bureau : le nom, le rôle, puis « Libre · peut commencer tout de suite » ou
 * « Occupé(e) · commencera après « … » ». Au clavier : les flèches (et Début / Fin) déplacent le choix,
 * Entrée ou Espace le valide ; le premier agent libre reçoit le focus à l'ouverture (`autoFocus`).
 * À partir de `SEARCH_THRESHOLD` agents, un champ filtre sur le nom ou le rôle ; la flèche bas y mène
 * à la liste filtrée.
 */
export function AgentChoiceList({
  choices,
  label,
  disabled,
  autoFocus = true,
  onChoose,
}: {
  choices: readonly AgentChoice[];
  label: string;
  disabled: boolean;
  autoFocus?: boolean;
  onChoose: (agentId: string) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const searchId = useId();
  const [query, setQuery] = useState("");
  const searchable = choices.length >= SEARCH_THRESHOLD;
  const shown = searchable ? filterAgentChoices(choices, query) : choices;
  const initial = firstChoice(shown);
  // L'indice de `choices` (et non de `shown`) sert au focus de départ : le champ n'est pas encore rempli.
  const startAt = firstChoice(choices);

  useEffect(() => {
    if (autoFocus && startAt !== null) refs.current[startAt]?.focus();
    // Au montage seulement : la liste ne reprend pas le focus quand une relecture la rafraîchit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = refs.current.findIndex((button) => button === document.activeElement);
    const next = moveChoice({ index: Math.max(index, 0), count: shown.length, key: event.key });
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <div className="flex flex-col gap-2">
      {searchable && (
        <div className="grid gap-1">
          <label htmlFor={searchId} className="sr-only">
            Rechercher un agent
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            placeholder="Rechercher un agent"
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" || shown.length === 0) return;
              event.preventDefault();
              refs.current[0]?.focus();
            }}
            className={`min-h-11 w-full rounded-lg bg-white px-3 py-2 text-sm text-[#1C1B22] ring-1 ring-[#8B8798] ${FOCUS_RING}`}
          />
        </div>
      )}
      {shown.length === 0 ? (
        <p role="status" className="px-1 py-2 text-sm text-[#4B4A55]">
          Aucun agent ne correspond
        </p>
      ) : (
        <div
          role="group"
          aria-label={label}
          onKeyDown={onKeyDown}
          className="flex flex-col gap-1.5"
        >
          {shown.map((choice, index) => (
            <button
              key={choice.agentId}
              ref={(element) => {
                refs.current[index] = element;
              }}
              type="button"
              disabled={disabled}
              title={agentLabel(choice)}
              onClick={() => onChoose(choice.agentId)}
              className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING} ${
                index === initial
                  ? "border-[#6366F1] bg-[#EEF2FF]"
                  : "border-transparent hover:bg-[#F5F3EF]"
              }`}
            >
              <AgentDot
                initial={choice.initial}
                color={choice.color}
                background={choice.background}
              />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block break-words text-sm font-bold">
                  {choice.name}
                  {choice.current && <span className="font-medium text-[#5B5A66]"> (actuel)</span>}
                </span>
                {choice.role !== "" && (
                  <span className="block truncate text-xs text-[#4B4A55]">{choice.role}</span>
                )}
                <span
                  className={`block text-xs ${choice.busy ? "text-[#92400E]" : "text-[#166534]"}`}
                >
                  {choice.detail}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
