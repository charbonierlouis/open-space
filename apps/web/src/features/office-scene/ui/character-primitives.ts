import type { PlacedCharacter } from "../domain/characters";
import { placeParts, type LocalPart, type Primitive } from "./primitives";

const SKIN = "#f2c9a0";
const PANTS = "#2f3b52";

/**
 * Modèle d'un personnage assis, dans le repère de son **pivot** (les hanches, sur l'assise) : avant =
 * -Z (vers l'écran), y vers le haut. Chaque pièce porte un nom stable (`torso`, `head`, `hair`,
 * `arm`, `leg`) : #8 pourra animer un personnage en réécrivant les matrices de ses instances
 * (contiguës, `owner` = agent) autour du pivot, sans changer cette structure.
 */
export function characterParts(color: string, hairColor: string): LocalPart[] {
  return [
    { part: "torso", offset: [0, 0.3, 0], size: [0.42, 0.55, 0.26], color },
    { part: "head", shape: "sphere", offset: [0, 0.74, -0.01], size: [0.3, 0.3, 0.3], color: SKIN },
    {
      part: "hair",
      shape: "hemisphere",
      offset: [0, 0.845, 0.02],
      size: [0.33, 0.17, 0.33],
      color: hairColor,
    },
    { part: "arm", offset: [-0.27, 0.3, -0.28], size: [0.1, 0.1, 0.62], color },
    { part: "arm", offset: [0.27, 0.3, -0.28], size: [0.1, 0.1, 0.62], color },
    { part: "leg", offset: [-0.1, 0.07, -0.2], size: [0.16, 0.14, 0.44], color: PANTS },
    { part: "leg", offset: [0.1, 0.07, -0.2], size: [0.16, 0.14, 0.44], color: PANTS },
    { part: "leg", offset: [-0.1, -0.22, -0.4], size: [0.14, 0.5, 0.14], color: PANTS },
    { part: "leg", offset: [0.1, -0.22, -0.4], size: [0.14, 0.5, 0.14], color: PANTS },
  ];
}

const SUIT = "#1f2a44";
const SHIRT = "#f8fafc";
const TIE = "#c9a227";
const SHOES = "#16181d";

/** Pivot du cou et des épaules du CEO (repère du pivot) : la scène y accroche la tête et les bras mobiles. */
export const CEO_NECK: [number, number, number] = [0, 0.6, 0];
export const CEO_SHOULDERS = {
  left: [-0.27, 0.34, 0.02] as [number, number, number],
  right: [0.27, 0.34, 0.02] as [number, number, number],
};

/**
 * Tenue distinctive du CEO (#89), même repère que `characterParts` : costume bleu nuit, chemise
 * blanche et cravate dorée. Les pièces mobiles sont nommées : `head` et `hair` (tête), `arm-left*` et
 * `arm-right*` (bras, manche et main) ; le reste est le buste, fixe. Dessiné et animé par la scène, hors des
 * instances partagées.
 */
export function ceoCharacterParts(hairColor: string): LocalPart[] {
  return [
    { part: "torso", offset: [0, 0.3, 0], size: [0.46, 0.58, 0.28], color: SUIT },
    { part: "shirt", offset: [0, 0.38, -0.141], size: [0.14, 0.4, 0.01], color: SHIRT },
    { part: "tie", offset: [0, 0.34, -0.148], size: [0.05, 0.34, 0.01], color: TIE },
    { part: "head", shape: "sphere", offset: [0, 0.74, -0.01], size: [0.3, 0.3, 0.3], color: SKIN },
    {
      part: "hair",
      shape: "hemisphere",
      offset: [0, 0.845, 0.02],
      size: [0.33, 0.17, 0.33],
      color: hairColor,
    },
    { part: "arm-left", offset: [-0.27, 0.34, -0.29], size: [0.11, 0.11, 0.62], color: SUIT },
    { part: "arm-left-hand", offset: [-0.27, 0.34, -0.62], size: [0.09, 0.09, 0.09], color: SKIN },
    { part: "arm-right", offset: [0.27, 0.34, -0.29], size: [0.11, 0.11, 0.62], color: SUIT },
    { part: "arm-right-hand", offset: [0.27, 0.34, -0.62], size: [0.09, 0.09, 0.09], color: SKIN },
    { part: "leg", offset: [-0.1, 0.07, -0.2], size: [0.17, 0.14, 0.44], color: SUIT },
    { part: "leg", offset: [0.1, 0.07, -0.2], size: [0.17, 0.14, 0.44], color: SUIT },
    { part: "leg", offset: [-0.1, -0.22, -0.4], size: [0.15, 0.5, 0.15], color: SUIT },
    { part: "leg", offset: [0.1, -0.22, -0.4], size: [0.15, 0.5, 0.15], color: SUIT },
    { part: "shoe", offset: [-0.1, -0.5, -0.44], size: [0.16, 0.08, 0.28], color: SHOES },
    { part: "shoe", offset: [0.1, -0.5, -0.44], size: [0.16, 0.08, 0.28], color: SHOES },
  ];
}

/** Pièces de tous les personnages d'agent (celles d'un même personnage sont contiguës) ; pas le CEO, animé à part. */
export function buildCharacterPrimitives(characters: readonly PlacedCharacter[]): Primitive[] {
  return characters
    .filter((character) => !character.ceo)
    .flatMap((character) =>
      placeParts(
        character.pivot,
        character.rotationY,
        characterParts(character.color, character.hairColor),
        character.agentId,
      ),
    );
}
