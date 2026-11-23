import { DEFAULT_BRIDGE_PORT } from "@open-space/shared";

export interface BridgeConfig {
  port: number;
  host: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const port = Number(env.OPEN_SPACE_BRIDGE_PORT ?? DEFAULT_BRIDGE_PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`OPEN_SPACE_BRIDGE_PORT invalide : ${env.OPEN_SPACE_BRIDGE_PORT}`);
  }
  // Le bridge n'écoute que sur la boucle locale : il ne doit jamais être exposé sur le réseau.
  return { port, host: "127.0.0.1" };
}
