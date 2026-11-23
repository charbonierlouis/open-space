import { DEFAULT_BRIDGE_PORT } from "@open-space/shared";

const TOKEN_KEY = "open-space:bridge-token";
const PORT_KEY = "open-space:bridge-port";

export function defaultPort(): number {
  const fromEnv = Number(process.env.NEXT_PUBLIC_BRIDGE_PORT);
  return isValidPort(fromEnv) ? fromEnv : DEFAULT_BRIDGE_PORT;
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function bridgeUrl(port: number): string {
  // 127.0.0.1 plutôt que localhost : le bridge n'écoute qu'en IPv4 (évite la résolution ::1).
  return `ws://127.0.0.1:${port}`;
}

export interface StoredPairing {
  token: string;
  port: number;
}

export function loadPairing(): StoredPairing {
  let token = "";
  let port = defaultPort();
  try {
    token = localStorage.getItem(TOKEN_KEY) ?? "";
    const saved = Number(localStorage.getItem(PORT_KEY));
    if (isValidPort(saved)) port = saved;
  } catch {
    // stockage indisponible (navigation privée, politique du navigateur)
  }
  return { token, port };
}

export function savePairing({ token, port }: StoredPairing): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(PORT_KEY, String(port));
  } catch {
    // ignoré : l'appairage reste valable pour la session
  }
}

export function clearPairing(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignoré
  }
}
