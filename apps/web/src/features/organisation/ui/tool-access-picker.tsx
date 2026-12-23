"use client";

import { CARD, CHOICE, CHOICE_INPUT } from "@/shared/ui/surface";
import { useId } from "react";
import type { ToolAccessView } from "./tool-access-view";
import { ToolBadge, ToolSwitch } from "./tool-switch";

/**
 * Choix des outils d'un niveau : hérité (« Tous les outils de … », lignes en lecture seule) ou « Choisir »,
 * avec un interrupteur par outil. Un outil que le niveau supérieur n'offre pas
 * est désactivé et dit pourquoi. Toute la logique est dans `tool-access-view` ; ici, de la glue.
 */
export function ToolAccessPicker({
  view,
  onSwitchAll,
  onToggle,
  disabled = false,
  description,
}: {
  description?: string | undefined;
  view: ToolAccessView;
  onSwitchAll: (all: boolean) => void;
  onToggle: (toolId: string) => void;
  disabled?: boolean;
}) {
  const uid = useId();
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="mb-1.5 text-sm font-bold">{view.title}</legend>
      {description && <p className="text-xs text-muted">{description}</p>}
      {view.empty ? (
        <p className="text-sm text-muted">{view.empty}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {[
              { all: true, label: view.allLabel },
              { all: false, label: "Choisir" },
            ].map((choice) => (
              <label key={choice.label} className={CHOICE}>
                <input
                  type="radio"
                  name={`${uid}-mode`}
                  checked={view.inherited === choice.all}
                  onChange={() => onSwitchAll(choice.all)}
                  aria-describedby={`${uid}-summary`}
                  className={CHOICE_INPUT}
                />
                {choice.label}
              </label>
            ))}
          </div>
          <p id={`${uid}-summary`} className="text-xs text-muted">
            {view.summary}
          </p>
          <ul className="flex flex-col gap-2">
            {view.rows.map((row) => (
              <li
                key={row.id}
                className={`${CARD} flex items-center gap-3 ${row.disabled ? "border-dashed text-muted" : ""}`}
              >
                <ToolBadge initial={row.initial} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{row.name}</span>
                  <span className="block text-xs text-muted">{row.kindLabel}</span>
                </span>
                {row.note && (
                  <span id={`${uid}-${row.id}-note`} className="shrink-0 text-xs font-semibold">
                    {row.note}
                  </span>
                )}
                <ToolSwitch
                  checked={row.checked}
                  label={row.name}
                  disabled={row.disabled}
                  onChange={() => onToggle(row.id)}
                  {...(row.note && { describedBy: `${uid}-${row.id}-note` })}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
