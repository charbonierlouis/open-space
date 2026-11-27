"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { AgentDot } from "./agent-dot";
import { firstChoice, moveChoice, type AgentChoice } from "./task-assign-view";

/**
 * Liste des agents d'un bureau, chacun avec « Libre · peut commencer tout de suite » ou « Occupé(e) ·
 * commencera après « … » ». Au clavier : les flèches (et Début / Fin) déplacent le choix, Entrée ou
 * Espace le valide ; le premier agent libre reçoit le focus à l'ouverture (`autoFocus`).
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
  const initial = firstChoice(choices);

  useEffect(() => {
    if (autoFocus && initial !== null) refs.current[initial]?.focus();
    // Au montage seulement : la liste ne reprend pas le focus quand une relecture la rafraîchit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = refs.current.findIndex((button) => button === document.activeElement);
    const next = moveChoice({ index: Math.max(index, 0), count: choices.length, key: event.key });
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <div role="group" aria-label={label} onKeyDown={onKeyDown} className="flex flex-col gap-1.5">
      {choices.map((choice, index) => (
        <button
          key={choice.agentId}
          ref={(element) => {
            refs.current[index] = element;
          }}
          type="button"
          disabled={disabled}
          onClick={() => onChoose(choice.agentId)}
          className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING} ${
            index === initial
              ? "border-[#6366F1] bg-[#EEF2FF]"
              : "border-transparent hover:bg-[#F5F3EF]"
          }`}
        >
          <AgentDot initial={choice.initial} color={choice.color} background={choice.background} />
          <span className="min-w-0">
            <span className="block text-sm font-bold">
              {choice.name}
              {choice.current && <span className="font-medium text-[#5B5A66]"> (actuel)</span>}
            </span>
            <span className={`block text-xs ${choice.busy ? "text-[#92400E]" : "text-[#166534]"}`}>
              {choice.detail}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
