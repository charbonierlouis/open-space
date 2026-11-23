import type { Clock } from "../application/ports/clock";

/** Horloge contrôlée à la main. */
export class FakeClock implements Clock {
  constructor(private current = 0) {}

  now(): number {
    return this.current;
  }

  advance(ms: number): void {
    this.current += ms;
  }
}
