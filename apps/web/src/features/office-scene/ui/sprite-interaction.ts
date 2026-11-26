import { Sprite } from "three";

/** Lancer de rayon d'un sprite (celui de three), mémorisé pour le rétablir à l'affichage. */
const SPRITE_RAYCAST = Sprite.prototype.raycast;
/** Lancer de rayon désactivé : n'ajoute aucun impact. */
const NO_RAYCAST: Sprite["raycast"] = () => {};

/**
 * Affiche ou masque un sprite **et** son interactivité : `visible = false` ne coupe pas le lancer de
 * rayon (three l'ignore), un bouton masqué volerait donc les clics destinés à ce qu'il recouvre.
 * Règle : interactif ⇔ affiché.
 */
export function setSpriteShown(sprite: Sprite, shown: boolean): void {
  sprite.visible = shown;
  sprite.raycast = shown ? SPRITE_RAYCAST : NO_RAYCAST;
}
