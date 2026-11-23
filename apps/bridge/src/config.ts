import { mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
  DEFAULT_ALLOWED_ORIGINS,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_MAX_CONCURRENT_AGENTS,
} from "@open-space/shared";

export interface BridgeConfig {
  port: number;
  host: string;
  /** Origins autorisées (défauts + `OPEN_SPACE_ALLOWED_ORIGINS`), comparaison exacte. */
  allowedOrigins: readonly string[];
  /** Token fixé via `OPEN_SPACE_BRIDGE_TOKEN` (dev/tests) ; sinon généré au démarrage. */
  token?: string;
  /**
   * Racine autorisée des dossiers de travail des agents (`OPEN_SPACE_WORKSPACE_ROOT`, défaut
   * `~/OpenSpace`). Chemin absolu normalisé, résolu sans toucher au disque : voir
   * `resolveWorkspaceRoot` pour la création et le `realpath` au démarrage.
   */
  workspaceRoot: string;
  /** Nombre maximal de sessions d'agents simultanées (`OPEN_SPACE_MAX_CONCURRENT_AGENTS`, ≥ 1). */
  maxConcurrentAgents: number;
}

/** Dossier racine par défaut des espaces de travail, relatif au dossier personnel. */
export const DEFAULT_WORKSPACE_DIRNAME = "OpenSpace";

/** Lève une erreur si la racine est `/` (ou une racine de lecteur) ou le dossier personnel lui-même. */
function assertWorkspaceRootAllowed(root: string, home: string): void {
  if (root === path.parse(root).root) {
    throw new Error(`OPEN_SPACE_WORKSPACE_ROOT : la racine du système de fichiers est refusée`);
  }
  if (root === path.resolve(home)) {
    throw new Error(
      `OPEN_SPACE_WORKSPACE_ROOT : le dossier personnel lui-même est refusé (utilisez un sous-dossier)`,
    );
  }
  const rel = path.relative(root, path.resolve(home));
  if (rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)) {
    throw new Error(
      `OPEN_SPACE_WORKSPACE_ROOT : un ancêtre du dossier personnel est refusé (utilisez un sous-dossier)`,
    );
  }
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

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): BridgeConfig {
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

  const rawRoot = env.OPEN_SPACE_WORKSPACE_ROOT?.trim();
  let workspaceRoot: string;
  if (!rawRoot) workspaceRoot = path.join(home, DEFAULT_WORKSPACE_DIRNAME);
  else if (rawRoot === "~") workspaceRoot = home;
  else if (rawRoot.startsWith("~/")) workspaceRoot = path.join(home, rawRoot.slice(2));
  else workspaceRoot = rawRoot;
  if (!path.isAbsolute(workspaceRoot)) {
    throw new Error(`OPEN_SPACE_WORKSPACE_ROOT doit être un chemin absolu : ${rawRoot}`);
  }
  workspaceRoot = path.resolve(workspaceRoot);
  assertWorkspaceRootAllowed(workspaceRoot, home);

  const rawMax = env.OPEN_SPACE_MAX_CONCURRENT_AGENTS?.trim();
  const maxConcurrentAgents = rawMax ? Number(rawMax) : DEFAULT_MAX_CONCURRENT_AGENTS;
  if (!Number.isInteger(maxConcurrentAgents) || maxConcurrentAgents < 1) {
    throw new Error(
      `OPEN_SPACE_MAX_CONCURRENT_AGENTS invalide (entier ≥ 1 attendu) : ${env.OPEN_SPACE_MAX_CONCURRENT_AGENTS}`,
    );
  }

  // Le bridge n'écoute que sur la boucle locale : il ne doit jamais être exposé sur le réseau.
  return { port, host: "127.0.0.1", allowedOrigins, token, workspaceRoot, maxConcurrentAgents };
}

/**
 * Crée la racine des espaces de travail si besoin et renvoie son chemin réel (liens symboliques
 * suivis). À appeler une fois au démarrage ; revérifie les interdits sur le chemin réel (un lien
 * symbolique ne doit pas permettre de viser `/` ou le dossier personnel).
 */
export function resolveWorkspaceRoot(root: string, home: string = homedir()): string {
  mkdirSync(root, { recursive: true });
  const real = realpathSync(root);
  assertWorkspaceRootAllowed(real, realpathSync(home));
  return real;
}
