import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";

/** Identifiants UUID v4 (`crypto.randomUUID()`, disponible côté serveur comme côté client). */
export class CryptoIdGenerator implements IdGenerator {
  newId(): Id {
    return crypto.randomUUID();
  }
}
