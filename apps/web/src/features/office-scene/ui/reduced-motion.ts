/** L'utilisateur préfère moins de mouvement (réglage du système) : pas d'animation continue. */
export const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
