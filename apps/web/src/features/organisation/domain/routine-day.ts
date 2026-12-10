import { resolveLocal, type LocalDate } from "./routine-time";

/**
 * Dernière minute (23:59, heure murale) d'un jour du calendrier dans un fuseau : la « date de fin »
 * d'une routine est incluse jusqu'à ce moment-là. Le fuseau doit être valide.
 */
export function endOfLocalDay(date: LocalDate, timeZone: string): number {
  return resolveLocal(date, 23 * 60 + 59, timeZone);
}
