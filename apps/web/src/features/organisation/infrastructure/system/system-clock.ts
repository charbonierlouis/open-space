import type { Clock } from "../../application/ports";

/** Horloge système, en millisecondes epoch. */
export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}
