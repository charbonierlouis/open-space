import path from "node:path";

/**
 * Binaire natif d'esbuild de l'app empaquetée (#153), hors de l'archive asar :
 * `<resources>/app.asar.unpacked/node_modules/@esbuild/<plateforme>-<arch>/bin/esbuild` (Windows :
 * `esbuild.exe` à la racine du paquet). `spawn` ne sait pas lancer un fichier de l'archive : le bridge
 * reçoit ce chemin par `ESBUILD_BINARY_PATH`.
 */
export function packagedEsbuildBinaryPath(
  resourcesPath: string,
  platform: string,
  arch: string,
): string {
  const pkg = path.join(
    resourcesPath,
    "app.asar.unpacked",
    "node_modules",
    "@esbuild",
    `${platform}-${arch}`,
  );
  return platform === "win32" ? path.join(pkg, "esbuild.exe") : path.join(pkg, "bin", "esbuild");
}
