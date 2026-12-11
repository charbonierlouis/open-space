import { randomBytes } from "node:crypto";
import type { DiscoveryEntryIds } from "../../application/ports/discovery-entry-ids";

/** Octets aléatoires d'un identifiant d'entrée : 18 octets = 144 bits (au moins 128), 24 caractères base64url. */
const ENTRY_ID_BYTES = 18;

/** Identifiants opaques des entrées découvertes : aléatoires cryptographiques, jamais dérivés d'un chemin. */
export class CryptoDiscoveryEntryIds implements DiscoveryEntryIds {
  newEntryId(): string {
    return randomBytes(ENTRY_ID_BYTES).toString("base64url");
  }
}
