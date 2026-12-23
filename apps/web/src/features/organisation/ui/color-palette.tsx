"use client";

import { useId } from "react";
import { colorChoices } from "./agent-sheet-view";

/**
 * Choix de la couleur de l'agent : la palette fixe du domaine en boutons radio natifs (flèches, une
 * seule tabulation pour le groupe). Le nom de la couleur est lu par les lecteurs d'écran ; la couleur
 * choisie est aussi marquée par un anneau (jamais la couleur seule).
 */
export function ColorPalette({
  value,
  saved = value,
  savedName,
  onChange,
}: {
  value: string;
  /** Couleur enregistrée de l'agent : proposée même hors palette. */
  saved?: string;
  /** Nom de `saved` si elle est hors palette (la couleur de la source d'une copie, #444). */
  savedName?: string;
  onChange: (color: string) => void;
}) {
  const name = useId();
  return (
    <div className="flex flex-wrap gap-1">
      {colorChoices(value, saved, savedName).map((choice) => (
        <label
          key={choice.color}
          className="relative flex size-11 cursor-pointer items-center justify-center"
        >
          <input
            type="radio"
            name={name}
            value={choice.color}
            checked={choice.selected}
            onChange={() => onChange(choice.color)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            style={{ background: choice.color }}
            className="size-8 rounded-lg border border-line-strong peer-checked:ring-2 peer-checked:ring-ink peer-checked:ring-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-focus"
          />
          <span className="sr-only">{choice.name}</span>
        </label>
      ))}
    </div>
  );
}
