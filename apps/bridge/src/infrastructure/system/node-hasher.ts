import { createHash } from "node:crypto";
import type { Hasher } from "../../application/ports/hasher";

/** SHA-256 de `node:crypto` (empreintes des outils). */
export class NodeHasher implements Hasher {
  sha256Hex(text: string): string {
    return createHash("sha256").update(text, "utf8").digest("hex");
  }
}
