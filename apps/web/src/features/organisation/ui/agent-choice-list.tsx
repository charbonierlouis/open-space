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
 * à la liste filtrée. Le choix proposé d'emblée est encadré, sauf si `suggest` est faux.
 */
export function AgentChoiceList({
  choices,
  label,
  disabled,
  autoFocus = true,
  suggest = true,
  onChoose,
}: {
  choices: readonly AgentChoice[];
  label: string;
  disabled: boolean;
  autoFocus?: boolean;
  suggest?: boolean;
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
            className={`min-h-11 w-full rounded-xl bg-surface px-3 py-2 text-sm text-ink ring-1 ring-line-strong ${FOCUS_RING}`}
          />
        </div>
      )}
      {shown.length === 0 ? (
        <p role="status" className="px-1 py-2 text-sm text-muted">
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
                suggest && index === initial
                  ? "border-accent bg-accent/10"
                  : "border-transparent hover:bg-surface2"
              }`}
            >
              <AgentDot
                initial={choice.initial}
                color={choice.color}
                background={choice.background}
              />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-sm font-bold break-words">
                  {choice.name}
                  {choice.current && <span className="font-medium text-muted"> (actuel)</span>}
                </span>
                {choice.role !== "" && (
                  <span className="block truncate text-xs text-muted">{choice.role}</span>
                )}
                <span className={`block text-xs ${choice.busy ? "text-warning" : "text-success"}`}>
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
