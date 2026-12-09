import type { JournalRecord } from "../domain/day-summary";

/** Journal d'activité de l'entreprise, lu en arrière dans le temps. */
export interface ActivityHistory {
  /**
   * Les entrées depuis `from` (ms epoch), dans n'importe quel ordre (au moins celles de la période,
   * éventuellement quelques plus anciennes). `null` : journal illisible.
   */
  since(from: number): Promise<JournalRecord[] | null>;
}
