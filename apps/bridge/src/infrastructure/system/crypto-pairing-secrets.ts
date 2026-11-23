import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PairingSecrets } from "../../application/ports/pairing-secrets";

/** Secrets d'appairage : token de 256 bits (base64url), comparaison en temps constant. */
export class CryptoPairingSecrets implements PairingSecrets {
  generateToken(): string {
    return randomBytes(32).toString("base64url");
  }

  /** Sans fuite sur la longueur : comparaison de condensés de taille fixe. */
  matches(expected: string, received: string): boolean {
    const digest = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(digest(expected), digest(received));
  }
}
