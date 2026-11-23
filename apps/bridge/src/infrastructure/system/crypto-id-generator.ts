import { randomUUID } from "node:crypto";
import type { IdGenerator } from "../../application/ports/id-generator";

/** Identifiants non devinables (UUID v4 cryptographique). */
export class CryptoIdGenerator implements IdGenerator {
  newRequestId(): string {
    return randomUUID();
  }
}
