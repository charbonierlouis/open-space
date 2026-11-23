import { DEFAULT_ALLOWED_ORIGINS, DEFAULT_BRIDGE_PORT } from "@open-space/shared";

export interface BridgeConfig {
  port: number;
  host: string;
  /** Origins autorisées (défauts + `OPEN_SPACE_ALLOWED_ORIGINS`), comparaison exacte. */
  allowedOrigins: readonly string[];
  /** Token fixé via `OPEN_SPACE_BRIDGE_TOKEN` (dev/tests) ; sinon généré au démarrage. */
  token?: string;
}

/**
 * Normalise une Origin (minuscules, sans slash final ni chemin) pour qu'elle corresponde à
 * l'en-tête `Origin` envoyé par le navigateur ; lève une erreur si la valeur est invalide.
 */
function normalizeOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`OPEN_SPACE_ALLOWED_ORIGINS : origine invalide « ${value} »`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`OPEN_SPACE_ALLOWED_ORIGINS : protocole non supporté « ${value} »`);
  }
  return url.origin;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  // Une variable vide équivaut à une variable absente (sinon Number("") vaudrait 0, port éphémère).
  const rawPort = env.OPEN_SPACE_BRIDGE_PORT?.trim();
  const port = rawPort ? Number(rawPort) : DEFAULT_BRIDGE_PORT;
  // Le port 0 (port éphémère) est toléré pour les tests.
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`OPEN_SPACE_BRIDGE_PORT invalide : ${env.OPEN_SPACE_BRIDGE_PORT}`);
  }

  const extraOrigins = (env.OPEN_SPACE_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "")
    .map(normalizeOrigin);
  const allowedOrigins = [...new Set([...DEFAULT_ALLOWED_ORIGINS, ...extraOrigins])];

  const token = env.OPEN_SPACE_BRIDGE_TOKEN?.trim() || undefined;

  // Le bridge n'écoute que sur la boucle locale : il ne doit jamais être exposé sur le réseau.
  return { port, host: "127.0.0.1", allowedOrigins, token };
}
