"use client";

import { useEffect, useRef } from "react";
import { isSameSlot, type FloorSlot } from "../domain/floor-slot";
import type { SlotChoice } from "./slot-choice-view";

/**
 * Choix de l'emplacement au clavier : un bouton radio par emplacement libre, libellé relatif aux
 * pièces voisines (« à droite de « Studio » »). Équivalent du plan, pour le clavier et les lecteurs d'écran.
 */
export function SlotRadioGroup({
  name,
  choices,
  chosen,
  onChoose,
  disabled = false,
}: {
  name: string;
  choices: readonly SlotChoice[];
  chosen: FloorSlot | null;
  onChoose: (slot: FloorSlot) => void;
  disabled?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const chosenKey = chosen ? `${chosen.x},${chosen.y}` : null;

  // L'emplacement choisi (présélectionné depuis la scène, ou refait par un refus) reste visible dans
  // la liste défilante, sans faire défiler la fenêtre.
  useEffect(() => {
    const ul = list.current;
    const row = ul?.querySelector("input:checked")?.closest("label");
    if (!ul || !row) return;
    const { offsetTop: top, offsetHeight: height } = row;
    if (top < ul.scrollTop) ul.scrollTop = top;
    else if (top + height > ul.scrollTop + ul.clientHeight) {
      ul.scrollTop = top + height - ul.clientHeight;
    }
  }, [chosenKey]);

  return (
    <ul
      ref={list}
      className="relative flex max-h-52 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1"
    >
      {choices.map(({ slot, label }) => (
        <li key={`${slot.x},${slot.y}`}>
          <label className="relative block cursor-pointer">
            <input
              type="radio"
              name={name}
              value={`${slot.x},${slot.y}`}
              checked={chosen !== null && isSameSlot(slot, chosen)}
              disabled={disabled}
              onChange={() => onChoose(slot)}
              className="peer sr-only"
            />
            <span className="flex min-h-11 items-center rounded-xl border-2 border-transparent bg-white/10 px-3 py-2 text-sm font-semibold text-white peer-checked:border-white peer-checked:bg-[#4F46E5] peer-focus-visible:ring-2 peer-focus-visible:ring-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#4F46E5] peer-disabled:opacity-50">
              <span className="first-letter:uppercase">{label}</span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
