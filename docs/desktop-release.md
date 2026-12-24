# Publier l'application de bureau (#81)

L'application de bureau (`apps/desktop`) est empaquetée par
[electron-builder](https://www.electron.build/) et publiée dans les **Releases GitHub** du dépôt.
Les versions installées se mettent à jour seules à partir de ces Releases (`electron-updater`).

## Ce qui est produit

| Système                      | Installeur                         | Fichier de mise à jour       |
| ---------------------------- | ---------------------------------- | ---------------------------- |
| macOS Apple Silicon et Intel | `Open-Space-mac-{arm64,x64}.dmg`   | `.zip` + `latest-mac.yml`    |
| Windows x64                  | `Open-Space-Setup.exe` (NSIS)      | `latest.yml` (+ `.blockmap`) |
| Linux x64 (bonus)            | `Open-Space-linux-x86_64.AppImage` | `latest-linux.yml`           |

**Les noms des installeurs ne portent pas de version** : le site d'Open Space pointe vers
`https://github.com/charbonierlouis/open-space/releases/latest/download/<nom>` (liste dans
`apps/web/src/features/bridge-connection/infrastructure/desktop-downloads.config.ts`). Les renommer
casse le bouton « Télécharger » du site : changer les deux ensemble. Le `.zip` macOS, lu par la mise
à jour automatique, garde `Open-Space-X.Y.Z-mac-{arm64,x64}.zip` (jamais le nom du `.dmg`) ;
`electron-updater` lit les noms dans les `latest*.yml`, pas dans la configuration. Les `.blockmap`
suivent le nom de leur installeur.

Chaque installeur embarque :

- dans l'archive `app.asar` : `dist/` (processus principal, hôte du bridge, préchargement de la
  fenêtre d'accord), `assets/` (icônes, page d'accord local), `package.json` et les dépendances de
  production (`node_modules`) ;
- hors de l'archive, dans `resources/claude/` : le **binaire Claude** du SDK propre à la plateforme
  et à l'architecture (`@anthropic-ai/claude-agent-sdk-<plateforme>-<arch>`). Un processus ne peut
  pas être lancé depuis l'archive asar : la coque transmet ce chemin au bridge
  (`OPEN_SPACE_CLAUDE_EXECUTABLE`) et l'utilise pour « Se reconnecter à Claude… ». Les autres paquets
  de plateforme ne sont pas embarqués ;
- `resources/app-update.yml` : la source des mises à jour (Releases GitHub du dépôt).

Chromium (outil « Navigateur ») n'est pas embarqué : le bridge le télécharge à la demande.

## Publier une version

1. Choisir le numéro `X.Y.Z` (semver strict, sans suffixe : une préversion n'est jamais proposée).
2. Mettre d'abord le site en production si le protocole a changé (voir [`deploiement.md`](deploiement.md)).
3. Créer et pousser le tag depuis `main` :

   ```bash
   git tag desktop-vX.Y.Z
   git push origin desktop-vX.Y.Z
   ```

4. Le workflow [`Desktop release`](../.github/workflows/desktop-release.yml) :
   - refuse de continuer si le protocole de l'app dépasse celui du site en production (#238) ;
   - vérifie la coque et le bridge (lint, types, tests) avant toute construction ;
   - crée la Release `desktop-vX.Y.Z` en **brouillon**, invisible pour `electron-updater` ;
   - construit les installeurs sur macOS, Windows et Linux, et chaque job dépose les siens et son
     `latest*.yml` directement dans la Release (#220) ;
   - contrôle la présence de `latest.yml`, `latest-mac.yml` et `latest-linux.yml` dans la Release,
     puis la **publie** et la marque « latest ».

   Les installeurs ne passent pas par le stockage d'artefacts de GitHub Actions, dont le quota
   bloquait la publication (environ 1,7 Go par version). La publication est **relançable** : une
   Release existante est réutilisée et ses fichiers sont remplacés (`gh release upload --clobber`).
   Une relance utilise le workflow du commit tagué : une correction du workflow ne s'applique qu'à
   un nouveau tag. Les actions sont épinglées par SHA.

La version de l'application vient du tag (`-c.extraMetadata.version`) : `apps/desktop/package.json`
garde `0.0.0`. Un tag mal formé fait échouer le workflow avant toute construction.

**Une seule famille de Releases « latest »** : `electron-updater` lit la dernière Release publiée du
dépôt, puis ses `latest*.yml`. Toute autre Release marquée « latest » (pour une autre partie du
projet) casserait les mises à jour : publier les autres Releases sans `--latest`, ou en préversion.

## Signature et notarisation (secrets de la CI)

La signature est **facultative** : sans secrets, le workflow construit des installeurs non signés
(avertissement dans le journal du job, pas d'échec). Pour supprimer les avertissements de sécurité
(Gatekeeper, SmartScreen), ajouter ces secrets dans **Settings → Secrets and variables → Actions**
du dépôt. **Aucun certificat ni mot de passe ne doit être commité.**

### macOS : signature et notarisation

| Secret                        | Contenu                                                              |
| ----------------------------- | -------------------------------------------------------------------- |
| `CSC_LINK`                    | Certificat « Developer ID Application » exporté en `.p12`, en base64 |
| `CSC_KEY_PASSWORD`            | Mot de passe du `.p12`                                               |
| `APPLE_ID`                    | Identifiant Apple du compte développeur                              |
| `APPLE_APP_SPECIFIC_PASSWORD` | Mot de passe d'application (appleid.apple.com → Mots de passe d'app) |
| `APPLE_TEAM_ID`               | Identifiant d'équipe (developer.apple.com → Membership)              |

1. Adhérer à l'Apple Developer Program, créer un certificat **Developer ID Application**
   (Xcode → Settings → Accounts → Manage Certificates, ou developer.apple.com).
2. Dans Trousseaux d'accès, exporter le certificat **et sa clé privée** en `.p12` avec un mot de
   passe, puis l'encoder : `base64 -i certificat.p12 | pbcopy` → secret `CSC_LINK`.
3. Créer un mot de passe d'application pour l'identifiant Apple → `APPLE_APP_SPECIFIC_PASSWORD`.

L'application est signée avec le runtime renforcé et les droits de
[`packaging/entitlements.mac.plist`](../apps/desktop/packaging/entitlements.mac.plist) (compilation
à la volée d'Electron et du binaire Claude). La notarisation n'a lieu que si les trois secrets
`APPLE_*` sont présents ; sans signature, elle est impossible.

Sans signature, macOS refuse d'ouvrir l'application téléchargée (« endommagée » ou « développeur non
identifié ») et **les mises à jour automatiques ne fonctionnent pas** sur macOS (Squirrel.Mac exige
une application signée). Les builds non signés ne servent qu'aux essais.

### Windows : signature

| Secret                 | Contenu                                                  |
| ---------------------- | -------------------------------------------------------- |
| `WIN_CSC_LINK`         | Certificat de signature de code `.p12`/`.pfx`, en base64 |
| `WIN_CSC_KEY_PASSWORD` | Mot de passe du certificat                               |

Encoder le certificat : `base64 -w0 certificat.pfx` (Linux) ou
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("certificat.pfx"))` (PowerShell). Un certificat
sur jeton matériel (EV) ou un service de signature cloud demande une configuration supplémentaire
d'electron-builder (`win.signtoolOptions` / `azureSignOptions`), hors de ce workflow.

Sans signature, SmartScreen avertit au premier lancement ; les mises à jour fonctionnent quand même.

## Mises à jour dans l'application

- **Vérification** une minute après le démarrage, puis toutes les 4 heures (version empaquetée
  seulement). Une mise à jour trouvée est téléchargée en arrière-plan.
- **Annonce** : notification système « Une mise à jour est prête — redémarrer » et entrée du même nom
  dans le menu de l'icône.
- **Installation** au clic sur cette entrée : la coque demande au bridge combien d'agents travaillent.
  S'il y en a (ou si le bridge ne répond pas), elle ne redémarre pas et prévient l'utilisateur ; sinon
  elle arrête proprement le bridge, installe et relance l'application. Le site peut aussi déclencher
  la mise à jour (#155), avec sa propre confirmation quand des agents travaillent.
  Les sessions interrompues pas encore arrêtées et une décision du CEO en cours comptent comme des
  agents au travail. Si une nouvelle préparation demandée par le site échoue, l'entrée disparaît
  jusqu'à la vérification suivante.
- **« Quitter » n'installe pas** une mise à jour téléchargée : l'installation passe uniquement par
  l'entrée du menu ou par le site. `autoInstallOnAppQuit` reste désactivé, car « Quitter » se termine
  par `app.exit()` après l'arrêt du bridge (installation à la sortie non garantie), et une fermeture
  de session ne doit pas installer à l'insu de l'utilisateur. La mise à jour reste proposée au
  prochain lancement (nouvelle vérification, téléchargement repris du cache).
- **À propos** : le menu de l'icône montre la version de l'application, du bridge et la plage du
  protocole web ↔ bridge.

## Construire en local

```bash
pnpm install
pnpm --filter desktop package   # build, binaire Claude de la machine, electron-builder --publish never
```

Les installeurs arrivent dans `apps/desktop/release/` (ignoré par git). `stage:claude` accepte
`--platform` et `--arch` (répétable) ; le paquet de chaque architecture demandée doit être installé
(dépendances optionnelles du SDK : pnpm n'installe que celles de la machine, d'où
`supportedArchitectures` ajouté par le workflow sur macOS). L'empaquetage croisé (construire pour un
autre système) n'est pas pris en charge : `${platform}` désigne le système qui construit.
