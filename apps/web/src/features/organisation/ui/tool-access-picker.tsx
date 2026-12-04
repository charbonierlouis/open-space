"use client";

import { useId } from "react";
import type { ToolAccessView } from "./tool-access-view";
import { ToolBadge, ToolSwitch } from "./tool-switch";

/**
 * Choix des outils d'un niveau : l'interrupteur « Tous les outils de … » (mode hérité, lignes en lecture
 * seule sur fond neutre) ou une sélection explicite à cocher. Un outil que le niveau supérieur n'offre pas
 * est désactivé et dit pourquoi. Toute la logique est dans `tool-access-view` ; ici, de la glue.
 */
export function ToolAccessPicker({
  view,
  onSwitchAll,
  onToggle,
  disabled = false,
}: {
  view: ToolAccessView;
  onSwitchAll: (all: boolean) => void;
  onToggle: (toolId: string) => void;
  disabled?: boolean;
}) {
  const uid = useId();
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="mb-1.5 text-sm font-bold">{view.title}</legend>
      {view.empty ? (
        <p className="text-sm text-[#5B5A66]">{view.empty}</p>
      ) : (
        <>
          <div
            className={`flex items-center gap-2 rounded-2xl border-2 p-2 ${
              view.inherited ? "border-[#4F46E5] bg-[#EEF2FF]" : "border-[#D4D4DE] bg-white"
            }`}
          >
            <ToolSwitch
              checked={view.inherited}
              label={view.allLabel}
              onChange={onSwitchAll}
              describedBy={`${uid}-summary`}
            />
            <span className="min-w-0 flex-1 text-sm font-bold">{view.allLabel}</span>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                view.inherited ? "bg-[#4F46E5] text-white" : "bg-zinc-200 text-[#3F3E4A]"
              }`}
            >
              {view.modeLabel}
            </span>
          </div>
          <p id={`${uid}-summary`} className="text-xs text-[#5B5A66]">
            {view.summary}
          </p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {view.rows.map((row) => (
              <li key={row.id}>
                <label
                  className={`flex min-h-11 items-center gap-3 rounded-xl border p-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#4F46E5] ${
                    row.disabled
                      ? "cursor-not-allowed border-dashed border-[#D4D4DE] bg-zinc-50 text-[#5B5A66]"
                      : "cursor-pointer border-[#D4D4DE] bg-white hover:bg-zinc-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={row.checked}
                    disabled={row.disabled}
                    onChange={() => onToggle(row.id)}
                    aria-describedby={row.note ? `${uid}-${row.id}-note` : undefined}
                    className="size-5 shrink-0 accent-[#4F46E5]"
                  />
                  <ToolBadge initial={row.initial} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{row.name}</span>
                    <span className="block text-xs text-[#5B5A66]">{row.kindLabel}</span>
                  </span>
                  {row.note && (
                    <span id={`${uid}-${row.id}-note`} className="shrink-0 text-xs font-semibold">
                      {row.note}
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
