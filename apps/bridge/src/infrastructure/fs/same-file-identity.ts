/** Identité d'un fichier telle que rendue par `stat` : inode et périphérique. */
export interface FileIdentity {
  readonly ino: number;
  readonly dev: number;
}

/**
 * Vrai si les deux identités désignent le même fichier.
 *
 * Sous Windows, Node rend `dev = 0` pour `lstat` / `stat` (par chemin) mais le numéro de série du
 * volume pour `fstat` (par descripteur) : on compare alors l'`ino` seul (identifiant de fichier
 * NTFS, unique par volume) dès que l'un des `dev` vaut 0. Ailleurs, `ino` et `dev` sont exigés.
 */
export function sameFileIdentity(
  a: FileIdentity,
  b: FileIdentity,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (a.ino !== b.ino) return false;
  if (platform === "win32" && (a.dev === 0 || b.dev === 0)) return true;
  return a.dev === b.dev;
}
