import { DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import type { BridgeEndpoint } from "../application/ports";
import { isValidPort } from "../domain/pairing";

/** Adresse du bridge : port par défaut de `NEXT_PUBLIC_BRIDGE_PORT` (sinon celui du protocole). */
export class EnvBridgeEndpoint implements BridgeEndpoint {
  // Littéral `process.env.NEXT_PUBLIC_…` : Next.js le remplace à la compilation.
  constructor(
    private readonly configuredPort: string | undefined = process.env.NEXT_PUBLIC_BRIDGE_PORT,
  ) {}

  defaultPort(): number {
    const fromEnv = Number(this.configuredPort);
    return isValidPort(fromEnv) ? fromEnv : DEFAULT_BRIDGE_PORT;
  }

  urlFor(port: number): string {
    // 127.0.0.1 plutôt que localhost : le bridge n'écoute qu'en IPv4 (évite la résolution ::1).
    return `ws://127.0.0.1:${port}`;
  }
}
