import { defineConfig } from "tsup";

// Deux fichiers JS : le processus principal d'Electron et le script hôte du bridge, exécuté dans un
// `utilityProcess` (qui exige un fichier JS). Le SDK Claude, `ws` et `playwright-core` restent
// externes (dépendances du package) : le SDK localise son binaire natif à l'exécution.
export default defineConfig({
  entry: {
    main: "src/interface/main/main.ts",
    "bridge-host": "src/interface/host/bridge-host.ts",
  },
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  external: ["electron"],
  // Le bridge et le package partagé ne sont pas publiés : ils sont embarqués dans les deux fichiers.
  noExternal: ["open-space-bridge", "@open-space/shared"],
  // Certaines dépendances embarquées (CommonJS) appellent `require` : disponible en ESM.
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});
