import type { Random } from "@/features/bridge-connection/application/ports";

/** Aléa constant (par défaut 1 : pas de réduction par le jitter). */
export class FixedRandom implements Random {
  constructor(private readonly value = 1) {}

  next(): number {
    return this.value;
  }
}
