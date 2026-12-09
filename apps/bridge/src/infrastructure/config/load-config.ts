import { statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { DEFAULT_ALLOWED_ORIGINS, DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { DEFAULT_MAX_CONCURRENT_AGENTS } from "@open-space/shared/domain";
import { assertWorkspaceRootAllowed } from "../../domain/workspace/workspace-root";
import { isInside } from "../../domain/workspace/path-segments";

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
   * `resolveWorkspaceRoot` (cas d'usage) pour la création et le `realpath` au démarrage.
   */
  workspaceRoot: string;
  /** Nombre maximal de sessions d'agents simultanées (`OPEN_SPACE_MAX_CONCURRENT_AGENTS`, ≥ 1). */
  maxConcurrentAgents: number;
  /** Dossier des données locales du bridge (`~/.open-space`) : autorisations d'outils, coffre. */
  dataDir: string;
  /**
   * Dossier des plugins (`OPEN_SPACE_PLUGINS_ROOT`, défaut `~/.open-space/plugins`) : un plugin ne
   * peut être chargé que si son chemin réel est STRICTEMENT à l'intérieur. Chemin absolu normalisé.
   */
  pluginsRoot: string;
  /**
   * Binaire Claude à lancer (`OPEN_SPACE_CLAUDE_EXECUTABLE`, chemin absolu normalisé, #81). Absent :
   * le SDK cherche celui de son paquet de plateforme. L'app de bureau empaquetée le fixe (binaire
   * embarqué hors de l'archive asar, que le SDK ne sait pas lancer).
   */
  claudeExecutable?: string;
}

/** Dossier des données locales, relatif au dossier personnel. */
export const DATA_DIRNAME = ".open-space";

/**
 * Longueur minimale d'un token personnalisé : plus court, l'app web le prendrait pour un code
 * d'appairage (6 caractères) et le token serait inutilisable.
 */
export const MIN_CUSTOM_TOKEN_LENGTH = 16;

/** Dossier racine par défaut des espaces de travail, relatif au dossier personnel. */
export const DEFAULT_WORKSPACE_DIRNAME = "OpenSpace";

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

/** Vrai si `file` est un fichier existant (lecture synchrone : la configuration se charge d'un bloc). */
function isExistingFile(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
  /** Vérification de l'existence d'un fichier (réglable pour les tests). */
  fileExists: (file: string) => boolean = isExistingFile,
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
  if (token !== undefined && token.length < MIN_CUSTOM_TOKEN_LENGTH) {
    throw new Error(
      `OPEN_SPACE_BRIDGE_TOKEN trop court : au moins ${MIN_CUSTOM_TOKEN_LENGTH} caractères exigés (un token court serait pris pour un code d'appairage). Retirez la variable pour en générer un.`,
    );
  }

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
  assertWorkspaceRootAllowed(workspaceRoot, home, path.sep);

  const rawMax = env.OPEN_SPACE_MAX_CONCURRENT_AGENTS?.trim();
  const maxConcurrentAgents = rawMax ? Number(rawMax) : DEFAULT_MAX_CONCURRENT_AGENTS;
  if (!Number.isInteger(maxConcurrentAgents) || maxConcurrentAgents < 1) {
    throw new Error(
      `OPEN_SPACE_MAX_CONCURRENT_AGENTS invalide (entier ≥ 1 attendu) : ${env.OPEN_SPACE_MAX_CONCURRENT_AGENTS}`,
    );
  }

  const dataDir = path.join(home, DATA_DIRNAME);
  const rawPlugins = env.OPEN_SPACE_PLUGINS_ROOT?.trim();
  let pluginsRoot: string;
  if (!rawPlugins) pluginsRoot = path.join(dataDir, "plugins");
  else if (rawPlugins === "~") pluginsRoot = home;
  else if (rawPlugins.startsWith("~/")) pluginsRoot = path.join(home, rawPlugins.slice(2));
  else pluginsRoot = rawPlugins;
  if (!path.isAbsolute(pluginsRoot)) {
    throw new Error(`OPEN_SPACE_PLUGINS_ROOT doit être un chemin absolu : ${rawPlugins}`);
  }
  pluginsRoot = path.resolve(pluginsRoot);
  // Ni la racine du disque ni le dossier personnel : tout leur contenu deviendrait « plugin ».
  if (pluginsRoot === path.parse(pluginsRoot).root || pluginsRoot === path.resolve(home)) {
    throw new Error(`OPEN_SPACE_PLUGINS_ROOT trop large : ${rawPlugins}`);
  }

  // Aucun chevauchement (dans les deux sens) : un agent qui écrit dans l'espace de travail ne doit
  // pas pouvoir toucher aux plugins ni aux autorisations et clés du bridge.
  for (const [name, dir] of [
    ["OPEN_SPACE_PLUGINS_ROOT", pluginsRoot],
    ["le dossier de données du bridge", dataDir],
  ] as const) {
    if (isInside(workspaceRoot, dir, path.sep) || isInside(dir, workspaceRoot, path.sep)) {
      throw new Error(
        `${name} chevauche OPEN_SPACE_WORKSPACE_ROOT : choisissez des dossiers distincts`,
      );
    }
  }

  const rawExecutable = env.OPEN_SPACE_CLAUDE_EXECUTABLE?.trim();
  if (rawExecutable && !path.isAbsolute(rawExecutable)) {
    throw new Error(`OPEN_SPACE_CLAUDE_EXECUTABLE doit être un chemin absolu : ${rawExecutable}`);
  }
  const claudeExecutable = rawExecutable ? path.resolve(rawExecutable) : undefined;
  // Vérifié dès le chargement : sinon chaque tâche échouerait plus tard, sans cause claire.
  if (claudeExecutable !== undefined && !fileExists(claudeExecutable)) {
    throw new Error(
      `OPEN_SPACE_CLAUDE_EXECUTABLE introuvable (fichier absent) : ${claudeExecutable}`,
    );
  }

  // Le bridge n'écoute que sur la boucle locale : il ne doit jamais être exposé sur le réseau.
  return {
    port,
    host: "127.0.0.1",
    allowedOrigins,
    token,
    workspaceRoot,
    maxConcurrentAgents,
    dataDir,
    pluginsRoot,
    ...(claudeExecutable === undefined ? {} : { claudeExecutable }),
  };
}
