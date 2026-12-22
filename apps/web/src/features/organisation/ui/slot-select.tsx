import { FIELD } from "@/shared/ui/surface";
import type { FloorSlot } from "../domain/floor-slot";
import type { SlotChoice } from "./slot-choice-view";

const keyOf = (slot: FloorSlot) => `${slot.x},${slot.y}`;

/**
 * Choix de l'emplacement : liste déroulante des emplacements libres, libellés par rapport aux pièces
 * voisines (« à droite de « Studio » »). Équivalent du plan, pour le clavier et les lecteurs d'écran.
 */
export function SlotSelect({
  id,
  choices,
  chosen,
  onChoose,
}: {
  id: string;
  choices: readonly SlotChoice[];
  chosen: FloorSlot | null;
  onChoose: (slot: FloorSlot) => void;
}) {
  return (
    <select
      id={id}
      value={chosen ? keyOf(chosen) : ""}
      onChange={(event) => {
        const picked = choices.find(({ slot }) => keyOf(slot) === event.target.value);
        if (picked) onChoose(picked.slot);
      }}
      className={FIELD}
    >
      {chosen === null && <option value="">Choisir un emplacement…</option>}
      {choices.map(({ slot, label }) => (
        <option key={keyOf(slot)} value={keyOf(slot)}>
          {label}
        </option>
      ))}
    </select>
  );
}
