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

/** Pièces de tous les personnages (celles d'un même personnage sont contiguës). */
export function buildCharacterPrimitives(characters: readonly PlacedCharacter[]): Primitive[] {
  return characters.flatMap((character) =>
    placeParts(
      character.pivot,
      character.rotationY,
      characterParts(character.color, character.hairColor),
      character.agentId,
    ),
  );
}
