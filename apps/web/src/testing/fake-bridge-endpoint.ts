import type { BridgeEndpoint } from "@/features/bridge-connection/application/ports";

/** Adresse du bridge : `ws://bridge.test:<port>`. */
export class FakeBridgeEndpoint implements BridgeEndpoint {
  constructor(private readonly port = 4317) {}

  defaultPort(): number {
    return this.port;
  }

  urlFor(port: number): string {
    return `ws://bridge.test:${port}`;
  }
}
