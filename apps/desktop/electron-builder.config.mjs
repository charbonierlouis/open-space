// Empaquetage de l'application de bureau (#81) : installeurs, binaire Claude embarqué, signature et
// flux de mises à jour. Aucun secret ici : certificats, mots de passe et identifiants Apple viennent
// des secrets de la CI (voir docs/desktop-release.md). La version vient du tag `desktop-vX.Y.Z`
// (`-c.extraMetadata.version` dans le workflow), pas de ce fichier.

/** @type {import("electron-builder").Configuration} */
const config = {
  appId: "app.openspace.desktop",
  productName: "Open Space",
  // Fichiers de mise à jour (zip) : avec la version. Sans espace : electron-updater remplace les espaces par des tirets dans les URL des Releases.
  artifactName: "Open-Space-${version}-${os}-${arch}.${ext}",
  // `packaging/` : icône de l'application (`icon.png`, 1024 px) et droits macOS.
  directories: { output: "release", buildResources: "packaging" },
  // Archive asar : le code compilé (le bridge y est embarqué par tsup), les icônes et la page
  // d'accord local. `node_modules` (dépendances de production) est ajouté par electron-builder.
  asar: true,
  // Hors de l'archive : le binaire natif d'esbuild (qui compile les composants React des livrables,
  // #153) ne lit pas dans un asar, ni les bibliothèques qu'il embarque dans le bundle (React, recharts,
  // lucide-react, Tailwind et leurs dépendances), ni ne se lance depuis l'archive (la coque passe son
  // chemin dépaqueté par `ESBUILD_BINARY_PATH`). Liste fermée ; un test vérifie qu'elle couvre toutes
  // les dépendances de ces bibliothèques (`packaged-dependencies.test.ts`).
  asarUnpack: [
    "**/node_modules/esbuild/**",
    "**/node_modules/@esbuild/**",
    "**/node_modules/react/**",
    "**/node_modules/react-dom/**",
    "**/node_modules/scheduler/**",
    "**/node_modules/react-is/**",
    "**/node_modules/lucide-react/**",
    "**/node_modules/tailwindcss/**",
    "**/node_modules/recharts/**",
    "**/node_modules/@reduxjs/**",
    "**/node_modules/react-redux/**",
    "**/node_modules/redux/**",
    "**/node_modules/redux-thunk/**",
    "**/node_modules/reselect/**",
    "**/node_modules/immer/**",
    "**/node_modules/es-toolkit/**",
    "**/node_modules/eventemitter3/**",
    "**/node_modules/decimal.js-light/**",
    "**/node_modules/use-sync-external-store/**",
    "**/node_modules/victory-vendor/**",
    "**/node_modules/@standard-schema/**",
    "**/node_modules/d3-*/**",
    "**/node_modules/internmap/**",
    "**/node_modules/tiny-invariant/**",
  ],
  files: [
    "dist/**/*",
    "!dist/**/*.map",
    "assets/**/*",
    "package.json",
    // Paquets de plateforme du SDK (≈ 200 Mo chacun) : seul celui de la cible est embarqué, hors asar.
    "!**/node_modules/@anthropic-ai/claude-agent-sdk-*/**",
  ],
  // Binaire Claude de la plateforme et de l'architecture cibles, préparé par `pnpm stage:claude`.
  extraResources: [{ from: "release/staging/claude/${platform}-${arch}", to: "claude" }],
  // Flux des mises à jour : Releases GitHub publiées (pas de brouillon), lues par electron-updater
  // (`app-update.yml` et `latest*.yml` sont générés à côté des installeurs).
  publish: {
    provider: "github",
    owner: "charbonierlouis",
    repo: "open-space",
    releaseType: "release",
  },
  mac: {
    category: "public.app-category.developer-tools",
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      // Le zip sert aux mises à jour automatiques (Squirrel.Mac ne lit pas le dmg).
      { target: "zip", arch: ["arm64", "x64"] },
    ],
    // Exigé par la notarisation ; la notarisation elle-même n'a lieu que si APPLE_ID,
    // APPLE_APP_SPECIFIC_PASSWORD et APPLE_TEAM_ID sont définis (secrets de la CI).
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: "packaging/entitlements.mac.plist",
    entitlementsInherit: "packaging/entitlements.mac.plist",
    // Pas d'icône dans le Dock : la coque vit dans la barre de menus (`app.dock.hide()`).
    extendInfo: { LSUIElement: true },
  },
  // Installeurs téléchargés par les utilisateurs (#82) : noms FIXES, sans version, pour que le site
  // pointe vers `releases/latest/download/<nom>`. Les `.blockmap` suivent le nom de leur installeur.
  // Les fichiers de mise à jour (`.zip` macOS) gardent la version : jamais le nom d'un installeur.
  dmg: { artifactName: "Open-Space-mac-${arch}.${ext}" },
  win: { target: [{ target: "nsis", arch: ["x64"] }] },
  nsis: {
    oneClick: true,
    perMachine: false,
    artifactName: "Open-Space-Setup.${ext}",
  },
  linux: {
    target: [{ target: "AppImage", arch: ["x64"] }],
    artifactName: "Open-Space-linux-x86_64.${ext}",
    executableName: "open-space",
    category: "Development",
  },
};

export default config;
