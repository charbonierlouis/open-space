/** Ce qui décide des animations d'ambiance : le choix mémorisé et la préférence du système. */
export interface AmbianceInputs {
  readonly userChoice: boolean;
  /** Le système demande « moins de mouvement ». */
  readonly systemReducedMotion: boolean;
}

export interface AmbianceAvailability {
  /** Les agents libres peuvent bouger. */
  readonly enabled: boolean;
  /** Le système impose l'arrêt : le réglage n'est pas modifiable, le choix est conservé. */
  readonly lockedBySystem: boolean;
}

/** « Moins de mouvement » l'emporte toujours sur le choix de l'utilisateur, sans l'effacer (#245). */
export const ambianceEnabled = ({
  userChoice,
  systemReducedMotion,
}: AmbianceInputs): AmbianceAvailability => ({
  enabled: userChoice && !systemReducedMotion,
  lockedBySystem: systemReducedMotion,
});
