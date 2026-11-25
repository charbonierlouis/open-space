import { panCorrection, type PanLimits } from "./camera-bounds";

/** Ce que la correction de pan lit et déplace des contrôles (forme minimale, sans dépendre de three). */
export interface PannableControls {
  target: { x: number; z: number };
  object: { position: { x: number; z: number } };
}

export interface PanKeeperSource {
  /** Limites de pan du cadrage courant, relues à chaque appel (jamais capturées). */
  pan: () => PanLimits;
  /** Vrai pendant la mise en place directe ou une transition : la cible traverse des zones hors cadrage. */
  suspended: () => boolean;
}

/**
 * Correction de pan : ramène la cible des contrôles dans l'emprise du cadrage courant (même
 * décalage sur la caméra, la vue se translate sans tourner). Les limites sont lues à chaque appel :
 * un gestionnaire d'évènement peut survivre à un changement de cadrage (drei ne rebranche
 * `onChange` qu'après l'effet de cadrage), et des limites périmées bloqueraient la caméra au bord
 * du bureau quitté.
 */
export function createPanKeeper(source: PanKeeperSource): (controls: PannableControls) => void {
  return (controls) => {
    if (source.suspended()) return;
    const { target, object } = controls;
    const { dx, dz } = panCorrection(target, source.pan());
    if (dx === 0 && dz === 0) return;
    target.x += dx;
    target.z += dz;
    object.position.x += dx;
    object.position.z += dz;
  };
}
