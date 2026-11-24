import type { Random } from "../application/ports";

export class MathRandom implements Random {
  next(): number {
    return Math.random();
  }
}
