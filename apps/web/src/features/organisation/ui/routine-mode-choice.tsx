"use client";

import { ROUTINE_MODE_CHOICES, ROUTINE_MODE_LEGEND, type RoutineMode } from "./routine-form-view";

/**
 * Première question de l'éditeur (#235) : « Confier une tâche » ou « Lancer un workflow ». Boutons radio
 * natifs (flèches au clavier) présentés en cartes ; le choix se lit au rond plein, pas seulement en couleur.
 */
export function RoutineModeChoice({
  name,
  value,
  disabled,
  onChange,
}: {
  name: string;
  value: RoutineMode;
  disabled: boolean;
  onChange: (mode: RoutineMode) => void;
}) {
  return (
    <fieldset role="radiogroup" className="min-w-0">
      <legend className="mb-1 text-sm font-bold">{ROUTINE_MODE_LEGEND}</legend>
      <div className="flex flex-col gap-2">
        {ROUTINE_MODE_CHOICES.map((choice) => {
          const checked = choice.value === value;
          return (
            <label key={choice.value} className="relative block cursor-pointer">
              <input
                type="radio"
                name={name}
                value={choice.value}
                checked={checked}
                disabled={disabled}
                aria-describedby={`${name}-${choice.value}`}
                aria-label={choice.label}
                onChange={() => onChange(choice.value)}
                className="peer sr-only"
              />
              <span
                className={`flex min-h-11 items-start gap-3 rounded-xl border-2 px-3 py-2 text-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-50 ${
                  checked ? "border-accent bg-accent/10" : "border-line-strong hover:bg-surface2"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 size-4 shrink-0 rounded-full border-2 ${
                    checked ? "border-accent bg-accent" : "border-line-strong"
                  }`}
                />
                <span className="min-w-0">
                  <span className="block font-bold">{choice.label}</span>
                  <span id={`${name}-${choice.value}`} className="block text-xs text-muted">
                    {choice.detail}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
