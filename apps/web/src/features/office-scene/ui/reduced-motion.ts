const QUERY = "(prefers-reduced-motion: reduce)";

/** L'utilisateur préfère moins de mouvement (réglage du système) : pas d'animation continue. */
export const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia(QUERY).matches;

/**
 * Suit la préférence en direct (le réglage du système peut changer pendant que la page est ouverte) :
 * `onChange` reçoit la nouvelle valeur. Renvoie l'arrêt de la surveillance.
 */
export function watchReducedMotion(onChange: (reduced: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const query = window.matchMedia(QUERY);
  const listener = () => onChange(query.matches);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
