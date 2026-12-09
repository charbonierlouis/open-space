// Jours civils locaux (le navigateur de l'utilisateur fait foi) : « aujourd'hui », « hier ».

/** Minuit local du jour de `time`. */
export function startOfDay(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

/** Minuit local de la veille (sûr aux changements d'heure : on recule d'un jour de calendrier). */
export function startOfPreviousDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - 1);
  return date.getTime();
}
