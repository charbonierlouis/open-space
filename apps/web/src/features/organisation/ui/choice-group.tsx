"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";

const pill =
  "flex min-h-11 cursor-pointer items-center justify-center rounded-xl border-2 px-3.5 py-2 text-center text-sm font-bold peer-focus-visible:ring-2 peer-focus-visible:ring-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#4F46E5] peer-disabled:cursor-not-allowed peer-disabled:opacity-50 ";

/**
 * Groupe de choix exclusifs : un `fieldset` et sa `legend`, des boutons radio natifs (flèches au
 * clavier) présentés en pastilles. L'état se lit au contour et à la couleur, mais aussi au bouton radio
 * coché que lisent les lecteurs d'écran.
 */
export function ChoiceGroup<T extends string>({
  legend,
  name,
  choices,
  value,
  onChange,
  disabled = false,
  describedBy,
}: {
  legend: string;
  name: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  describedBy?: string;
}) {
  return (
    <fieldset aria-describedby={describedBy} className="min-w-0">
      <legend className="mb-1 text-sm font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <label key={choice.value} className="relative flex">
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={choice.value === value}
              disabled={disabled}
              onChange={() => onChange(choice.value)}
              className="peer sr-only"
            />
            <span
              className={
                pill +
                (choice.value === value
                  ? "border-[#4F46E5] bg-[#4F46E5] text-white"
                  : "border-[#8E8EA0] bg-white text-[#1C1B22] hover:bg-zinc-100")
              }
            >
              {choice.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Plusieurs choix cumulables (jours de la semaine) : un `fieldset` et sa `legend`, des cases à cocher
 * natives présentées en pastilles ; `name` de chaque case : le nom complet du jour (« lundi »).
 */
export function CheckGroup({
  legend,
  choices,
  selected,
  onToggle,
  disabled = false,
  invalid = false,
  describedBy,
}: {
  legend: string;
  choices: readonly { value: number; label: string; name: string }[];
  selected: readonly number[];
  onToggle: (value: number) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <fieldset
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : undefined}
      className="min-w-0"
    >
      <legend className="mb-1 text-sm font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => {
          const checked = selected.includes(choice.value);
          return (
            <label key={choice.value} className="relative flex">
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                aria-label={choice.name}
                aria-invalid={invalid ? true : undefined}
                onChange={() => onToggle(choice.value)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={
                  pill +
                  "min-w-12 " +
                  (checked
                    ? "border-[#4F46E5] bg-[#4F46E5] text-white"
                    : "border-[#8E8EA0] bg-white text-[#1C1B22] hover:bg-zinc-100")
                }
              >
                {choice.label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export const FIELD_CLASS =
  "min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-[#B91C1C] " +
  FOCUS_RING;

/** Message d'erreur d'un champ, relié par `aria-describedby` (annoncé à son apparition). */
export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-sm font-medium text-red-800">
      {message}
    </p>
  );
}
