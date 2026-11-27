import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { PAIRING_CODE_ALPHABET, PAIRING_CODE_LENGTH } from "@open-space/shared/domain";
import type { PairingSecrets } from "../../application/ports/pairing-secrets";

/** Secrets d'appairage : token de 256 bits (base64url), code court, comparaison en temps constant. */
export class CryptoPairingSecrets implements PairingSecrets {
  generateToken(): string {
    return randomBytes(32).toString("base64url");
  }

  /** Code court : `randomInt` tire sans biais (rejet) chaque caractère dans l'alphabet Crockford. */
  generatePairingCode(): string {
    let code = "";
    for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
      code += PAIRING_CODE_ALPHABET[randomInt(PAIRING_CODE_ALPHABET.length)];
    }
    return code;
  }

  /** Sans fuite sur la longueur : comparaison de condensés de taille fixe. */
  matches(expected: string, received: string): boolean {
    const digest = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(digest(expected), digest(received));
  }
}
