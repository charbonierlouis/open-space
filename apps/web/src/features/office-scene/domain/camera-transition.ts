/** Raffinement de l'approche : part de l'écart résorbée par seconde (en exponentielle). */
const RATE = 9;
/** En deçà de cet écart, la valeur se cale sur l'objectif (sinon l'approche ne finit jamais). */
const SNAP_EPSILON = 1e-3;

/**
 * Rapproche `current` de `goal` en `dtSeconds` (lissage exponentiel, indépendant de la cadence
 * d'images) ; se cale exactement sur l'objectif quand l'écart devient négligeable. Pure : la
 * transition de la caméra la rappelle à chaque image tant qu'elle n'a pas atteint son objectif.
 */
export function approach(current: number, goal: number, dtSeconds: number): number {
  const gap = goal - current;
  if (Math.abs(gap) < SNAP_EPSILON) return goal;
  return current + gap * (1 - Math.exp(-RATE * dtSeconds));
}

/** Durée maximale d'une transition : au-delà, la caméra se cale sur son objectif quoi qu'il arrive. */
export const MAX_TRANSITION_SECONDS = 1.5;
/** En deçà de ce déplacement total (par image), la pose est considérée comme immobile. */
const STALL_EPSILON = 1e-6;

/** Position au sol de la cible et zoom de la caméra. */
export interface CameraPose {
  x: number;
  z: number;
  zoom: number;
}

export interface ZoomRange {
  min: number;
  max: number;
}

/**
 * Plage de zoom à laisser aux contrôles pendant une transition : la plus large des deux cadrages,
 * pour que le zoom ne saute pas (le `minZoom` du nouveau cadrage ne s'applique qu'à l'arrivée).
 */
export function zoomRangeDuringTransition(current: ZoomRange, next: ZoomRange): ZoomRange {
  return { min: Math.min(current.min, next.min), max: Math.max(current.max, next.max) };
}

export interface TransitionStep {
  pose: CameraPose;
  done: boolean;
}

/** Résultat réutilisable : `stepTransition` l'écrit sans rien allouer (appelée à chaque image). */
export function createTransitionStep(): TransitionStep {
  return { pose: { x: 0, z: 0, zoom: 1 }, done: false };
}

/**
 * Une image de la transition de caméra. Le zoom visé est borné à `range` à chaque image (la plage
 * suit la fenêtre : OrbitControls borne le zoom, un objectif hors plage ne serait jamais atteint).
 * La transition est terminée quand la pose a rejoint l'objectif, qu'elle ne bouge plus (zoom
 * contraint ailleurs) ou que `MAX_TRANSITION_SECONDS` est écoulée (`elapsedSeconds`, cumulé, image
 * courante comprise). Pure : l'appelant l'enchaîne dans `useFrame` (en passant un `out` réutilisé,
 * `current` pouvant être le même objet que `out.pose`).
 */
export function stepTransition(
  current: CameraPose,
  goal: CameraPose,
  range: ZoomRange,
  dtSeconds: number,
  elapsedSeconds: number,
  out: TransitionStep = createTransitionStep(),
): TransitionStep {
  const targetZoom = Math.min(range.max, Math.max(range.min, goal.zoom));
  const { pose } = out;
  if (elapsedSeconds >= MAX_TRANSITION_SECONDS) {
    pose.x = goal.x;
    pose.z = goal.z;
    pose.zoom = targetZoom;
    out.done = true;
    return out;
  }
  const x = approach(current.x, goal.x, dtSeconds);
  const z = approach(current.z, goal.z, dtSeconds);
  const zoom = approach(current.zoom, targetZoom, dtSeconds);
  const reached = x === goal.x && z === goal.z && zoom === targetZoom;
  const moved = Math.abs(x - current.x) + Math.abs(z - current.z) + Math.abs(zoom - current.zoom);
  pose.x = x;
  pose.z = z;
  pose.zoom = zoom;
  out.done = reached || (dtSeconds > 0 && moved < STALL_EPSILON);
  return out;
}
