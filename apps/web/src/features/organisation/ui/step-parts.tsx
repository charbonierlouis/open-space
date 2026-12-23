"use client";

import type { ReactNode } from "react";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon } from "@/shared/ui/icons";
import type { SeatChoice } from "./hire-step-view";

// Parties communes aux étapes de la boutique : embauche (#45) et duplication (#444).

export const STEP_FOOTER =
  "flex flex-wrap justify-end gap-2 max-sm:sticky max-sm:bottom-0 max-sm:-mx-5 max-sm:border-t max-sm:border-line max-sm:bg-surface max-sm:px-5 max-sm:py-3";

export const STEP_SUBMIT = `min-h-11 rounded-xl bg-accent px-5 py-2 text-sm font-bold text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-full ${FOCUS_RING}`;

/** « ← Boutique ». */
export function BackToShop({ id, onBack }: { id: string; onBack: () => void }) {
  return (
    <div>
      <button
        type="button"
        id={id}
        onClick={onBack}
        className={`min-h-11 rounded-xl px-3 py-2 text-sm font-bold text-accent hover:bg-accent/10 disabled:opacity-50 ${FOCUS_RING}`}
      >
        <span aria-hidden="true">← </span>Boutique
      </button>
    </div>
  );
}

/** Pastille à initiale et titre de l'étape (focalisable : la boutique y pose le focus à l'aller). */
export function StepHeader({
  initial,
  background,
  titleId,
  title,
  children,
}: {
  initial: string;
  background: string;
  titleId: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4">
      <span
        aria-hidden="true"
        className="flex size-16 shrink-0 items-center justify-center rounded-full text-2xl font-bold text-night"
        style={{ background }}
      >
        {initial}
      </span>
      <div className="min-w-0">
        <h3 id={titleId} tabIndex={-1} className="text-xl font-bold break-words">
          {title}
        </h3>
        <p className="text-sm text-muted">{children}</p>
      </div>
    </div>
  );
}

/** Bureaux en cartes radio avec pastilles de postes, puis « Ouvrir un nouveau bureau ». */
export function OfficeSeatCards({
  legend,
  group,
  choices,
  selected,
  onSelect,
  onBuild,
  notice,
}: {
  legend: string;
  /** Nom du groupe radio. */
  group: string;
  choices: readonly SeatChoice[];
  selected: Id | null;
  onSelect: (officeId: Id) => void;
  onBuild: () => void;
  notice: string | null;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="sr-only">{legend}</legend>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {choices.map((choice) => (
          <li key={choice.id}>
            <label
              className={`relative block h-full ${choice.full ? "cursor-not-allowed" : "cursor-pointer"}`}
            >
              <input
                type="radio"
                name={group}
                value={choice.id}
                checked={selected === choice.id}
                disabled={choice.full}
                onChange={() => onSelect(choice.id)}
                className="peer sr-only"
              />
              <span
                className={`flex h-full min-h-14 flex-col gap-2 rounded-xl border-2 border-transparent p-4 shadow-[0_0_0_1px_var(--color-line)] peer-checked:border-accent peer-checked:bg-accent/10 peer-checked:shadow-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-halo peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus ${
                  choice.full ? "bg-surface2 text-muted" : "bg-surface"
                }`}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-base font-bold break-words">{choice.name}</span>
                  {choice.full && (
                    <span className="shrink-0 rounded-full bg-line px-2.5 py-0.5 text-xs font-bold text-night">
                      Complet
                    </span>
                  )}
                </span>
                <span className="text-[13px] break-words text-muted">{choice.projectLine}</span>
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="flex flex-wrap gap-1">
                    {choice.seats.map((seat, index) =>
                      seat.kind === "taken" ? (
                        <span
                          key={index}
                          className="size-4 rounded-full"
                          style={{ background: seat.color }}
                        />
                      ) : (
                        <span
                          key={index}
                          className="size-4 rounded-full border-2 border-line-strong"
                        />
                      ),
                    )}
                  </span>
                  {!choice.full && <span className="text-xs text-muted">{choice.freeLabel}</span>}
                </span>
              </span>
            </label>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={onBuild}
            className={`flex h-full min-h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line p-4 text-sm font-bold text-accent hover:bg-accent/10 ${FOCUS_RING}`}
          >
            <PlusIcon className="size-4" />
            Ouvrir un nouveau bureau
          </button>
        </li>
      </ul>
      {notice !== null && (
        <p role="status" className="text-sm font-medium text-warning">
          {notice}
        </p>
      )}
    </fieldset>
  );
}
