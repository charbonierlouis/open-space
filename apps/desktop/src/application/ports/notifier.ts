/** Notification du système (non bloquante, sans action). */
export interface Notifier {
  /** Affiche une notification ; sans effet là où le système ne les prend pas en charge. */
  notify(title: string, body: string): void;
}
