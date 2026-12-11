import { createHash, randomBytes } from "node:crypto";
import type { OAuthSecrets } from "../../application/ports/oauth-secrets";

/** `state` et PKCE `S256` tirés de `node:crypto` (32 octets aléatoires, base64url). */
export class CryptoOAuthSecrets implements OAuthSecrets {
  newState(): string {
    return randomBytes(32).toString("base64url");
  }

  newPkce(): { verifier: string; challenge: string } {
    const verifier = randomBytes(32).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
  }
}
