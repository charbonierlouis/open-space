import { defineConfig } from "tsup";

// Fichiers JS de la coque :
//  - `main.js` : le processus principal d'Electron ;
//  - `bridge-host.js` : le script hôte du bridge, exécuté dans un `utilityProcess` (qui exige un
//    fichier JS). Le SDK Claude, `ws` et `playwright-core` restent externes (dépendances du
//    package) : le SDK localise son binaire natif à l'exécution ;
//  - `consent-preload.cjs` (#156) : préchargement de la fenêtre d'accord local, en CommonJS (seul
//    format accepté par un préchargement en bac à sable), sans bannière ni dépendance.
// Le dossier `dist` est vidé par le script `build` (deux builds parallèles ne peuvent pas le nettoyer).
export default defineConfig([
  {
    entry: {
      main: "src/interface/main/main.ts",
      "bridge-host": "src/interface/host/bridge-host.ts",
    },
    format: ["esm"],
    target: "node22",
    platform: "node",
    clean: false,
    external: ["electron"],
    // Le bridge et le package partagé ne sont pas publiés : ils sont embarqués dans les deux fichiers.
    noExternal: ["open-space-bridge", "@open-space/shared"],
    // Certaines dépendances embarquées (CommonJS) appellent `require` : disponible en ESM.
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
  },
  {
    entry: { "consent-preload": "src/infrastructure/consent-preload.ts" },
    format: ["cjs"],
    target: "node22",
    platform: "node",
    clean: false,
    external: ["electron"],
    outExtension: () => ({ js: ".cjs" }),
  },
]);
