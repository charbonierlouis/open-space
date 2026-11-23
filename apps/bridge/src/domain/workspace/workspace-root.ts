import { pathSegments } from "./path-segments";

/** Racine d'un lecteur Windows (`C:`) : seul segment d'une racine de lecteur. */
const DRIVE_SEGMENT = /^[A-Za-z]:$/;

/**
 * Invariants de la racine des espaces de travail : jamais la racine du système de fichiers (ou
 * d'un lecteur), le dossier personnel lui-même ni l'un de ses ancêtres. Chemins absolus
 * normalisés ; lève une erreur au premier invariant violé.
 */
export function assertWorkspaceRootAllowed(root: string, home: string, separator = "/"): void {
  const rootSegments = pathSegments(root, separator);
  const homeSegments = pathSegments(home, separator);
  const isFilesystemRoot =
    rootSegments.length === 0 ||
    (rootSegments.length === 1 && DRIVE_SEGMENT.test(rootSegments[0] ?? ""));
  if (isFilesystemRoot) {
    throw new Error(`OPEN_SPACE_WORKSPACE_ROOT : la racine du système de fichiers est refusée`);
  }
  const rootIsPrefixOfHome = rootSegments.every(
    (segment, index) => homeSegments[index] === segment,
  );
  if (rootIsPrefixOfHome && rootSegments.length === homeSegments.length) {
    throw new Error(
      `OPEN_SPACE_WORKSPACE_ROOT : le dossier personnel lui-même est refusé (utilisez un sous-dossier)`,
    );
  }
  if (rootIsPrefixOfHome) {
    throw new Error(
      `OPEN_SPACE_WORKSPACE_ROOT : un ancêtre du dossier personnel est refusé (utilisez un sous-dossier)`,
    );
  }
}
