import type { Clock } from "../../application/ports/clock";

/** Horloge système. `Date.now` est lu à chaque appel (les fausses minuteries de test le remplacent). */
export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}
