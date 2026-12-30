# Open Space

Gérez vos agents Claude Code comme une entreprise, dans un open space en 3D : voyez ce que fait
chaque agent, affectez des tâches, ouvrez des bureaux, recrutez et formez vos agents.

## Architecture

```
┌──────────── Vercel ────────────┐           ┌──────── Votre machine ─────┐
│ apps/web (Next.js)             │ ◄──WS───► │ apps/bridge (CLI)          │
│ • Vue 3D, tâches, recrutement  │ localhost │ • Claude Agent SDK         │
│ • Base de données, API         │           │ • Claude Code connecté à   │
│                                │           │   votre compte             │
└────────────────────────────────┘           └────────────────────────────┘
```

| Dossier           | Rôle                                                                          |
| ----------------- | ----------------------------------------------------------------------------- |
| `apps/web`        | App Next.js (App Router, Tailwind), déployée sur Vercel                       |
| `apps/bridge`     | CLI local qui pilote Claude Code et communique avec l'app via WebSocket       |
| `apps/desktop`    | App de bureau Electron : fait tourner le bridge sans Node installé (#79)      |
| `packages/shared` | Types partagés : modèles métier et protocole d'événements entre web et bridge |

L'app hébergée ne peut pas exécuter Claude Code elle-même (fonctions serverless, pas d'accès à
votre compte Claude local) : c'est le rôle du bridge, qui tourne sur votre machine et n'écoute
que sur `127.0.0.1`.

## Prérequis

- Node.js 22+ (`nvm use`)
- pnpm 10 (`corepack enable`)
- [Claude Code](https://code.claude.com) installé et connecté à votre compte (pour le bridge)

## Démarrage

```bash
pnpm install
pnpm dev
```

- App web : http://localhost:3000
- Bridge : `ws://127.0.0.1:4317` (port modifiable via `OPEN_SPACE_BRIDGE_PORT`)

Variables d'environnement du bridge :

| Variable                           | Rôle                                                                                                                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPEN_SPACE_BRIDGE_PORT`           | Port du serveur WebSocket (défaut `4317`)                                                                                                                                                                |
| `OPEN_SPACE_ALLOWED_ORIGINS`       | Origins supplémentaires autorisées, séparées par des virgules (ex. `https://app.vercel.app`)                                                                                                             |
| `OPEN_SPACE_BRIDGE_TOKEN`          | Fixe le token d'appairage (dev/tests), **16 caractères minimum** (le bridge refuse de démarrer sinon : un token court serait pris pour un code d'appairage) ; sinon généré et affiché à chaque démarrage |
| `OPEN_SPACE_WORKSPACE_ROOT`        | Racine autorisée des dossiers de travail des agents (défaut `~/OpenSpace`, créée au démarrage ; `/`, le dossier personnel et ses ancêtres sont refusés)                                                  |
| `OPEN_SPACE_MAX_CONCURRENT_AGENTS` | Nombre maximal d'agents exécutés en parallèle (entier ≥ 1, défaut `10`) ; le réglage de l'entreprise (3 par défaut) s'applique en plus                                                                   |
| `OPEN_SPACE_PLUGINS_ROOT`          | Dossier des plugins reliables (défaut `~/.open-space/plugins` ; ne doit pas chevaucher `OPEN_SPACE_WORKSPACE_ROOT`)                                                                                      |
| `OPEN_SPACE_CLAUDE_EXECUTABLE`     | Chemin absolu du binaire Claude à lancer (doit exister, vérifié au démarrage) ; sinon celui du paquet de plateforme du SDK (l'app de bureau empaquetée le fixe sur son binaire embarqué)                 |
| `OPEN_SPACE_BROWSER_EXECUTABLE`    | Chemin du Chrome / Chromium / Edge que pilotent les agents (outil « Navigateur ») ; sinon détecté sur la machine, puis dans `~/.open-space/browsers`                                                     |
| `OPEN_SPACE_BROWSER_NO_SANDBOX`    | `1` désactive le bac à sable de Chromium (CI dont le noyau interdit les espaces de noms utilisateur) ; jamais par défaut (déjà désactivé si le bridge tourne en root)                                    |

**Navigateur des agents** : l'outil « Navigateur » pilote un Chrome, Chromium ou Edge **local**
(profil temporaire par tâche, sans cookies ni stockage, fermé à la fin de la tâche). Le bridge cherche
l'exécutable dans `OPEN_SPACE_BROWSER_EXECUTABLE`, puis les installations usuelles, puis
`~/.open-space/browsers`. Si rien n'est trouvé, la liaison de l'outil affiche **dans le terminal du
bridge** la demande de téléchargement de Chromium (≈ 150 Mo, dans `~/.open-space/browsers`) : sans votre
accord (réponse « oui », « non » par défaut), rien n'est téléchargé. Les adresses du réseau local (`localhost`, `192.168.x.x`,
`.local`…) demandent toujours votre accord, sauf entrée explicite dans la liste des domaines autorisés.

Pour **relier un outil** (plugin, navigateur), ou **ajouter / retirer un connecteur**, la demande s'affiche dans le terminal du bridge : sous
`pnpm dev`, Turborepo ne lui transmet pas l'entrée ; lancez le bridge dans un terminal séparé
(`pnpm --filter open-space-bridge dev`). Dans l'**app de bureau**, c'est une petite fenêtre Open Space
qui s'ouvre sur l'ordinateur (« Refuser » par défaut, saisie masquée d'une clé ou de variables).

**Connecteurs : ceux de Claude Code** (#290) : les connecteurs MCP d'Open Space sont exactement ceux
de Claude Code sur l'ordinateur relié, de portée utilisateur (`~/.claude.json`) et ceux du compte
claude.ai (plus les connecteurs gérés par l'organisation, en lecture seule), avec leur état. Tout agent
y a accès. Depuis la fenêtre « Outils » du site :

- **Ajouter** un connecteur (nom, transport, commande ou adresse ; jamais de clé sur le site) affiche
  une demande d'accord sur l'ordinateur, qui montre la commande ou l'adresse complète et permet d'y
  saisir, masquées, une clé ou des variables ; accepté, le bridge lance
  `claude mcp add-json <nom> - --scope user` (configuration sur l'entrée standard, jamais dans la ligne
  de commande).
- **Se connecter** (connecteur « authentification requise ») ouvre un terminal qui exécute
  `claude mcp login <nom>` : la connexion se fait dans Claude Code et le navigateur de l'ordinateur.
  Open Space ne range aucun jeton et n'ouvre aucun port de retour OAuth.
- **Retirer** (portée utilisateur seulement, après accord sur l'ordinateur) lance
  `claude mcp remove <nom> --scope user` : le connecteur disparaît aussi de Claude Code. Un connecteur
  claude.ai se retire sur claude.ai (Paramètres → Connecteurs).
- **Autoriser automatiquement** (protocole v28, #297) : un connecteur autorisé automatiquement est
  appelé par tous les agents sans demande de validation, **y compris pour écrire** chez le service
  (modifier un fichier Figma, fusionner une PR). L'activer demande un accord sur l'ordinateur (qui cite
  le nom et la source du connecteur) ; le désactiver n'en demande aucun et prend effet dès l'appel
  suivant. Le réglage reste sur l'ordinateur (`connector-trust.json`, droits 0600), lié au connecteur
  tel qu'il est configuré : un connecteur retiré, modifié ou de même nom d'une autre source ne le
  conserve pas. Les connecteurs gérés par l'organisation ne peuvent pas l'être. Un site plus ancien
  (v27) ne voit pas le réglage. Depuis le site (#298) : interrupteur « Autoriser automatiquement » sur
  chaque connecteur (Réglages → Outils de l'entreprise), ou bouton « Toujours autoriser ce connecteur »
  dans la demande de permission ; dans les deux cas, « Confirmez sur votre ordinateur » s'affiche
  jusqu'à l'accord, et un refus ne change rien. Les appels ainsi accordés portent la mention
  « Accordé automatiquement » dans le fil de la tâche.

Le binaire utilisé est celui du bridge (celui de l'app de bureau, sinon celui du SDK) : pas besoin de
`claude` dans le `PATH`. Détail : `docs/architecture.md`, § « Connecteurs : Claude Code seule
source (#290, v27) ».

Ces variables fonctionnent aussi avec `pnpm dev` : `apps/bridge/turbo.json` transmet au bridge
seul les variables `OPEN_SPACE_*` et celles de l'authentification Claude (`ANTHROPIC_*`,
`CLAUDE_*`), et `turbo.json` transmet au web `NEXT_PUBLIC_*`, `DATABASE_URL`, `CLERK_*` et
`OPEN_SPACE_DEV_USER_ID` (Turborepo filtre
sinon toute variable non déclarée ; `pnpm check:env` le vérifie). Pour fixer durablement la racine des projets, par exemple sur le
dossier Documents, ajoutez à `~/.zshrc` :

```bash
export OPEN_SPACE_WORKSPACE_ROOT=~/Documents
```

Sur macOS, le dossier Documents est protégé : au premier accès, autorisez votre terminal à y
accéder (sinon la liste des projets reste vide ; réglage : Réglages Système → Confidentialité et
sécurité → Fichiers et dossiers).

Le bridge refuse toute connexion dont l'`Origin` n'est pas autorisée (403), y compris les clients
sans en-tête `Origin`. Au démarrage, le bridge affiche un **code d'appairage** court (`K7M-4QX`, 10 min, usage unique) à saisir dans l'app, puis le token (réglages avancés). Le code ne sert qu'à obtenir le token : après 5 essais ratés, le code est brûlé et plus aucun code n'est accepté pendant 1 min (durée doublée à chaque code brûlé à la suite, 60 min au plus) ; le bridge affiche alors un nouveau code. L'app peut aussi demander la liste des projets (`projects.list` : noms des sous-dossiers directs de la racine des espaces de travail, sans fichiers, dossiers cachés ni liens sortant de la racine). Avant appairage, le bridge admet au plus 8 connexions simultanées (fermeture 1013 au-delà) et refuse tout message de plus de 4 Ko (fermeture 1009) ; la limite reste 1 Mo après appairage. Le contrôle des 4 Ko a lieu une fois le message reçu : un client non appairé peut faire lire jusqu'à 1 Mo par connexion avant d'être refusé (8 Mo au plus). Ces limites protègent des pages web (déjà filtrées par l'`Origin`) ; un processus local malveillant, qui tourne avec vos droits, n'est pas dans le périmètre (il pourrait aussi bien arrêter le bridge).

**Confinement des agents** : le confinement porte sur le dossier de départ et les outils fichiers
(Read, Write, Edit, MultiEdit, NotebookEdit, Glob, Grep, LS : refus définitif hors du dossier de
travail de la tâche, y compris pour un outil non listé) ; un outil Bash approuvé dispose des droits
complets de l'utilisateur (le sandbox Bash relève de l'issue #33). N'approuvez `Bash` que pour des
agents de confiance.

**Permissions (validation du manager)** : chaque agent a une politique `toolApproval`.

- `allowedTools` : outils exécutés sans demande.
- `ask_always` : tout autre outil fait l'objet d'une `permission.request` à l'interface ; l'outil
  n'est exécuté que sur `permission.response` avec `allow: true` (l'accord ne vaut que pour cet
  appel).
- `auto_read_only` : comme `ask_always`, mais Read, Glob, Grep et LS sont exécutés sans demande.
- Modifier des fichiers et lancer des commandes ne sont automatiques (dans `allowedTools`) que par choix
  explicite de l'utilisateur, depuis la fiche d'un agent restreint (niveau « Automatique », #203) ; le
  web ne l'est jamais.
- Connecteurs (outils `mcp__<serveur>__…`, #290) : plus de niveau par connecteur. Un outil de
  connecteur est demandé, sauf s'il est dans `allowedTools` ou annoté « lecture seule » par le serveur
  avec `auto_read_only`. Un serveur de portée projet, locale ou inconnue est refusé. Le bouton
  « Toujours autoriser » passe la capacité concernée en « Automatique » sur la fiche ; pour un
  connecteur, il vaut **pour cette tâche** seulement (rien n'est enregistré sur l'agent) ; seule
  l'« autorisation automatique » du connecteur (voir plus haut) vaut durablement. Il n'est
  jamais proposé pour le web, le CEO ni l'écriture d'un fichier auto-exécuté.
- Outils de fonctionnement (`ToolSearch`, `TodoWrite`, `ListMcpResourcesTool`, `ReadMcpResourceTool`) :
  jamais de demande.
- Skills de l'espace de travail (protocole v22, #209) : placez-les dans `.claude/skills/<nom>/SKILL.md`,
  dans le dossier de travail de la tâche ou dans un dossier parent, jusqu'à la racine de l'espace de
  travail incluse (jamais au-delà ; un lien symbolique qui en sort est ignoré). Citez `/<nom>` dans le
  titre ou la description de la tâche pour que l'agent appelle la skill. Les réglages du projet
  (`.claude/settings.json`, `CLAUDE.md`, `.mcp.json`) restent ignorés. Chaque appel de `Skill` est
  demandé ; « Toujours autoriser » sur la demande passe cette skill en « Automatique » pour l'agent
  (fiche de l'agent, section « Skills » : Jamais / Vous demande avant / Automatique, et « Retirer »). Les
  commandes qu'une skill lance passent par la garde comme les autres outils. La skill est **copiée**
  dans un plugin temporaire de la session : la copie ne suit aucun lien (recontrôlée fichier par
  fichier, bornée en fichiers, dossiers, profondeur et octets ; une skill dont la copie échoue est
  ignorée et journalisée ; les dossiers temporaires `open-space-skills-<pid>-…` d'un bridge interrompu sont purgés au démarrage suivant, jamais ceux d'un bridge encore actif). L'en-tête de `SKILL.md` y est réduit à `name` (toujours le nom du dossier) et `description`
  (`allowed-tools`, `hooks`, `model`… sont retirés) et les commandes exécutées au chargement
  (`` !`cmd` `` et blocs ` ```! `) ne sont pas exécutées automatiquement : elles sont neutralisées
  (`` ! `cmd` ``). Toute écriture sous un dossier `.claude` est toujours demandée, sans « Toujours
  autoriser » : une skill « Automatique » ne peut pas être réécrite par un agent sans votre accord.

Capacités non cochées (`requestableTools`, protocole v18) : quand la liste est présente, tout outil
intégré hors de `allowedTools`, de la lecture seule en `auto_read_only` et de cette liste est
**interdit** : refus définitif, sans `permission.request` (même si l'utilisateur cliquerait sur
« Autoriser »), avec un message pour l'agent ; le modèle ne voit même pas ces outils. Liste absente :
comportement d'avant la v18. Les outils MCP (connecteurs, plugins, navigateur) ne sont pas concernés.

Outils d'organisation (protocole v23, #212) : quand `task.assign` porte le contexte `organisation`
(équipe, bureaux, profondeur, budget), la session reçoit le serveur interne `open_space_organisation`
(nom réservé : un connecteur ne peut pas le prendre) avec `list_team` (lecture du contexte) et
`create_task`. Ces deux outils sont **toujours exécutés sans demande**, quelle que soit la politique
de l'agent. `create_task` valide l'entrée (titre, description, agent de l'équipe, bureau, budget),
diffuse `agent.action` aux onglets connectés en v23 ou plus et attend la première réponse
`agent.action_result` définitive (30 s au plus ; une seule action en attente par session) : le site
crée la tâche, le bridge n'a aucun stockage. Aucun onglet connecté, délai dépassé ou fin de session :
l'outil rend une erreur claire et l'agent poursuit sa tâche. Sans contexte, aucun de ces outils
n'existe.

Question d'un agent (protocole v32, #326) : la session reçoit l'outil `ask_user` (serveur interne
`open_space_questions`), exécuté sans demande. Une question valide **termine la session** ; la tâche attend
votre réponse (panneau de l'agent), puis repart dans une nouvelle session avec la question et la réponse.
Avec un site plus ancien, l'outil n'est pas proposé.

Workflows d'un agent (protocole v24, #213) : si le contexte `organisation` porte aussi `workflows`
(catalogue de l'entreprise, budgets), la session reçoit en plus `list_workflows` (lecture : catalogue,
workflows créés pendant la session, budgets, format d'un workflow), `create_workflow` (brouillon
complet : le bridge ne vérifie que la forme, la taille de 64 Kio et les agents de l'équipe, le
serveur applique les règles du domaine et rend son premier refus au modèle, qui peut corriger),
`start_workflow` (sur une tâche créée par l'agent depuis la même tâche source) et le champ
`workflowId` de `create_task` (crée puis lance, tout ou rien). Ces outils sont aussi exécutés sans
demande, uniquement si le contexte porte `workflows` (garde et `allowedTools` suivent). Budgets
locaux : 2 créations de workflows et 5 lancements par tâche source (un `create_task` avec
`workflowId` consomme une tâche et un lancement ; un budget à 0 laisse l'outil présent mais refuse
l'appel). Une action de workflow n'est émise ni rejouée qu'aux onglets négociés en v24 (aucun :
erreur claire immédiate), et la réponse d'une connexion plus ancienne est refusée.

Le bridge n'approuve jamais de lui-même. Pour chaque appel d'outil, il applique dans l'ordre :
confinement (refus), outil interdit (refus), écriture d'un fichier auto-exécuté (demande), outils
interactifs `AskUserQuestion` / `EnterPlanMode` / `ExitPlanMode` (refus : pas d'interface), serveur MCP de source non admise (refus), outil de fonctionnement, niveau de la skill (exécuté, refusé ou demandé selon son niveau), outil
auto-approuvé (exécuté), sinon demande à l'utilisateur. Pendant
l'attente, l'agent passe en `waiting_permission`. Sans réponse sous 5 minutes, l'outil est refusé
(`permission.resolved` avec `timeout`) et l'agent poursuit sa tâche. Une demande est annulée
(`cancelled`) si la tâche est interrompue ou terminée. Un onglet qui se (re)connecte reçoit à
nouveau les demandes en attente.

## App de bureau (Electron)

`apps/desktop` fait tourner le bridge pour quelqu'un qui n'a pas Node installé : une icône dans la
barre de menus (macOS) ou la zone de notification (Windows), sans fenêtre. Le bridge s'exécute dans
un `utilityProcess` d'Electron (le Node embarqué) et réutilise la racine de composition de
`apps/bridge` (`open-space-bridge/embedded`) : aucune logique métier n'est dupliquée. Il n'écoute
toujours que sur `ws://127.0.0.1:4317`. L'empaquetage, la signature et les mises à jour (#81) ne sont
pas encore là.

**Relier un outil** (plugin, navigateur), **ajouter ou retirer un connecteur** : la demande d'accord
local s'affiche dans une petite fenêtre dédiée de l'app (tout l'outil ou la commande, ce qu'il pourra
faire). « Refuser » est le bouton par défaut (Échap et la fermeture refusent aussi) ; la clé d'accès ou
les variables d'un connecteur ajouté se saisissent là, masquées, et sont confiées à Claude Code. Sans réponse en 2 minutes, ou si le bridge s'arrête, la fenêtre se ferme et
l'outil reste non relié.

```bash
pnpm --filter desktop dev   # compile, puis ouvre l'application (l'app web : pnpm --filter @open-space/web dev)
```

Le menu de l'icône affiche l'état (relié / en attente / erreur / authentification Claude refusée) et le
code d'appairage à saisir dans l'app web (faute de terminal pour le lire), et propose : « Ouvrir
Open Space », « Racine des espaces de travail… » (dossier Documents par défaut ; le bridge redémarre
avec la nouvelle), « Démarrer à l'ouverture de session » (macOS et Windows), « Afficher les
journaux » et « Quitter ». « Quitter » arrête proprement les sessions d'agents (comme Ctrl+C, arrêt
forcé après 8 s). Fermer une fenêtre ne quitte jamais ; une seconde ouverture réaffiche la première.
« Ouvrir Open Space » relie automatiquement le navigateur à l'ordinateur (lien à usage unique de 2 min,
sans saisie de code ; le code du menu reste le recours) ; au premier lancement, l'app s'ouvre ainsi et
une notification indique où est l'icône.
Si la session Claude expire, une entrée « Se reconnecter à Claude… » ouvre un terminal qui exécute
`claude /login` avec le binaire livré avec le SDK.

| Variable                 | Rôle                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `OPEN_SPACE_WEB_URL`     | App web ouverte par « Ouvrir Open Space » (défaut `http://localhost:3000`)            |
| `OPEN_SPACE_*` du bridge | Transmises au bridge (port, origins autorisées…), sauf la racine : réglée par le menu |

L'origine de `OPEN_SPACE_WEB_URL` est ajoutée aux origins autorisées du bridge. Les réglages sont
dans le dossier de données de l'application (`settings.json`), les journaux dans son dossier des
journaux (`open-space.log`). `pnpm dev` (racine) ne lance pas l'app de bureau : elle démarrerait un
second bridge sur le même port.

## Base de données (Organisation)

Les bureaux, agents, tâches et le journal d'activité sont stockés dans Postgres (Drizzle, driver
`pg`) et exposés par l'API REST locale `/api` (voir `docs/architecture.md`, « Organisation (#5) »).

Variables d'environnement (noms seulement ; jamais de valeur dans le dépôt, `.env*` est ignoré) :

| Variable                | Rôle                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | Chaîne de connexion de l'app à l'exécution (poolée sur un hébergeur serverless)              |
| `DATABASE_URL_UNPOOLED` | Connexion directe, utilisée par `db:migrate` (et par `db:seed` si elle est définie)          |
| `TEST_DATABASE_URL`     | Optionnelle : base **jetable** (nom contenant `test`) pour le test d'intégration des verrous |

Procédure locale (Postgres 16 ou plus récent) :

```bash
createdb open_space
export DATABASE_URL=postgres://<utilisateur>@127.0.0.1:5432/open_space
export DATABASE_URL_UNPOOLED=$DATABASE_URL
pnpm --filter @open-space/web db:migrate   # applique apps/web/drizzle (versionné)
pnpm --filter @open-space/web db:seed      # 1 bureau, 3 agents ; sans effet s'il existe déjà
pnpm dev
```

### Mettre le site en production

Le site en ligne suit la branche `production`, pas `main` (décision, bascule, protection et retour
arrière : [`docs/deploiement.md`](docs/deploiement.md)). **Tant que la bascule Vercel décrite là-bas
n'est pas faite, chaque fusion sur `main` part encore en production.** Procédure provisoire, à la main,
jusqu'à la commande de #237 :

1. Choisir un commit de `main` dont la CI est verte. Contrôler, avant de toucher à la base, qu'il
   descend de la version en ligne et qu'il est bien fusionné, puis relire ce qui part :

   ```bash
   git fetch origin
   git merge-base --is-ancestor origin/production <sha> && git merge-base --is-ancestor <sha> origin/main && echo OK
   git log --oneline origin/production..<sha>
   ```

2. Lister les migrations en attente **d'après la base**, pas d'après git (une migration a pu être
   reportée) : ce sont celles de `apps/web/drizzle/meta/_journal.json`, à ce commit, dont `when` dépasse
   la valeur rendue par :

   ```sql
   select max(created_at) from drizzle.__drizzle_migrations;
   ```

3. Se placer sur ce commit et appliquer les migrations (`db:migrate`) **avant** le code, sauf celles
   marquées « déployer d'abord » ci-dessous. Si une migration échoue, s'arrêter là.
4. Avancer la branche, sans jamais forcer :

   ```bash
   git push origin <sha>:refs/heads/production
   ```

5. Vérifier dans Vercel que le déploiement « Production » porte bien ce commit, puis vérifier le site.
6. Appliquer maintenant les migrations « déployer d'abord ». Publier l'app de bureau (`desktop-v*`)
   seulement ensuite.

**Ne jamais mélanger les deux sortes de migrations dans une mise en production** : `db:migrate` applique
tout ce qui est en attente. S'il y a les deux, avancer en plusieurs fois, par des commits intermédiaires.
Exemple, si la 0027 et les suivantes sont en attente : mettre d'abord en production `8c26ec2c` (#271,
dernière migration 0025), puis migrer depuis un commit récent et le mettre en production.

### Ordre des migrations

**Ordre de déploiement des migrations 0006 et 0007.** Les migrations s'appliquent à la main
(`db:migrate`), jamais au démarrage. Appliquez 0006 **et** 0007, puis déployez aussitôt le code :

- code déployé avant 0007 : `DrizzleRateLimiter.hit` lève et, le limiteur étant fermé par défaut
  (voulu : sans compteur, pas de requête non limitée), toutes les routes répondent 500 ;
- 0006 appliquée avant le nouveau code : l'ancien `AgentRepository.delete` comptait sur
  `ON DELETE SET NULL` et échoue pour un agent qui a des tâches. La fenêtre entre migration et
  déploiement n'affecte donc que le renvoi d'un agent.

**Migration 0027 : déployer d'abord, migrer ensuite.** Elle remplace par `{{nom}}` le prénom écrit en
dur dans les consignes des agents déjà recrutés (#272). Appliquez-la **après** le déploiement du code
qui sait remplacer cette variable (#271) ; sinon ces agents recevraient « Tu es {{nom}} » tel quel.
`db:migrate` applique aussi toute migration antérieure encore en attente.

**Migration 0029 : migrer d'abord, déployer ensuite.** Elle ajoute la colonne des consignes de bureau
(#445), que le nouveau code lit ; l'ancien code, qui l'ignore, continue de fonctionner avec elle.
Si la 0027 est encore en attente, le code de #271 doit déjà être en production : `db:migrate` applique
les deux.

**Migration 0030 : migrer d'abord, déployer ensuite.** Elle ajoute le nombre maximal d'agents au travail
d'une entreprise (#409). Sans cette colonne, le nouveau code ne lit plus aucune entreprise et l'API répond
500 ; l'ancien code, qui l'ignore, continue de fonctionner avec elle. Même réserve que ci-dessus pour la 0027.

**Migration 0033 : migrer d'abord, déployer ensuite.** Elle ajoute la date de fin d'une tâche (#449) et la
remplit, pour les tâches déjà terminées, avec leur dernière modification. L'ancien code, qui l'ignore,
continue de fonctionner avec elle.

**Migrations 0031 et 0032 : migrer d'abord, déployer ensuite.** Elles ajoutent les groupes d'agents (#397) :
deux tables vides et une colonne facultative sur les tâches. Sans elles, le nouveau code ne lit plus les
tâches ; l'ancien code les ignore et continue de fonctionner. Retour arrière après usage des groupes : lancer
d'abord `apps/web/scripts/rollback-group-tasks.sql`.

`db:seed` ne crée l'entreprise héritée que sur une base sans entreprise ; il réutilise celle qui n'a
pas encore de propriétaire, et n'ajoute rien (message explicite) si tous les comptes en ont un.

`pnpm dev` et `pnpm start` n'écoutent que sur `127.0.0.1`. Sans Clerk configuré (voir « Comptes »
ci-dessous), l'API refuse tout hôte non local, toute écriture d'origine étrangère et répond 503 sur
Vercel : ne l'exposez pas sur le réseau. Avec Clerk, l'authentification protège l'API (401 sans
session) et les hôtes non locaux sont admis.

## Comptes (Clerk)

Chaque compte a sa propre entreprise (bureaux, agents, tâches) : on la retrouve en se reconnectant,
depuis n'importe quel navigateur. Sans session, aucune page ne s'affiche (redirection vers la
connexion) et l'API répond 401.

1. Créez une application Clerk (gratuite) sur [clerk.com](https://clerk.com) ; activez les
   connexions voulues (Google, GitHub, e-mail).
2. Dans _API keys_, copiez les deux clés et mettez-les dans `apps/web/.env.local` (ignoré par git,
   ne les commitez jamais ; `apps/web/.env.example` liste les noms) :

   ```bash
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```

3. `pnpm dev`, puis ouvrez <http://localhost:3000> : la page de connexion s'affiche.

À la première connexion, une entreprise vide est créée ; s'il existait des données d'avant les
comptes, elles sont rattachées au premier compte Clerk qui se connecte. **Se connecter soi-même en
premier** après le déploiement, sans quoi un autre compte récupérerait ces données.

**Développement sans Clerk** : `OPEN_SPACE_DEV_USER_ID=dev pnpm dev` ouvre l'application avec un
utilisateur fixe (aucune connexion ; le menu du compte l'indique). Ignoré en production et sur
Vercel, et sans effet dès que les deux clés Clerk sont définies. Une seule des deux clés ne suffit
pas : configuration incomplète, aucun accès (pas de repli sur l'utilisateur de développement).
Ce mode **ne récupère pas les données existantes** : l'utilisateur de développement reçoit sa propre
entreprise vide, et l'entreprise héritée reste disponible pour le premier vrai compte Clerk.
**Ne pointez jamais `DATABASE_URL` vers la base de production en local** : le mode développement
n'a aucune authentification et y créerait des données.

**Sécurité de l'API** : limitation à 120 requêtes par minute et par utilisateur (compteur dans
Postgres, 429 avec `Retry-After`), corps limité à 64 Kio, origine des écritures vérifiée.
`OPEN_SPACE_ALLOWED_ORIGINS` (facultative, origines `https://hôte` séparées par des virgules)
ajoute des origines admises pour les écritures, pour un domaine personnalisé derrière un proxy qui
réécrit `Host`. En mode `OPEN_SPACE_DEV_USER_ID`, ne jamais exposer le serveur (pas de
`-H 0.0.0.0`, pas de tunnel). Détail : `docs/architecture.md`, « Sécurité de l'API ».

**Sans clés ni utilisateur de développement** (CI, `pnpm build`), l'application ne montre aucune
donnée : toute page renvoie vers une page « Configurez Clerk » qui explique quoi renseigner, et
l'API répond 401. Les tests et la CI n'ont besoin d'aucune clé Clerk.

**Ce qui reste propre à l'appareil** : l'appairage avec votre ordinateur (token du bridge) est
enregistré dans le navigateur, pas dans le compte. Se connecter sur un autre navigateur ou
appareil restitue l'entreprise, mais le lien avec l'ordinateur est à refaire (le menu du compte
et la fenêtre de première connexion le rappellent).

Après un changement de `schema.ts` : `pnpm --filter @open-space/web db:generate` produit la migration
SQL à commiter (jamais `drizzle-kit push`, jamais de modification manuelle d'une migration).
Exceptions : `0005_companies.sql` (migration de données : rattachement des données existantes à
l'entreprise héritée) et `0006_composite_company_foreign_keys.sql` (ordre des contraintes et
vérification préalable des données) ont été complétées à la main, et `0027_agent_name_variable.sql`
(migration de données seule) est écrite à la main (`drizzle-kit generate --custom`) ; leurs snapshots restent
cohérents avec `schema.ts` (`db:generate` ne produit rien).

Les tests (`pnpm test`) n'ont besoin d'aucune base : PGlite (Postgres en WASM) rejoue les migrations.
PGlite sérialisant les transactions, les verrous `SELECT … FOR UPDATE` ne se prouvent que sur un
vrai Postgres : `TEST_DATABASE_URL=postgres://<utilisateur>@127.0.0.1:5432/open_space_test pnpm --filter
@open-space/web test:unit drizzle-organisation.postgres` (ignoré sans la variable, donc en CI ;
**vide toutes les tables** de la base indiquée).

## Scripts

| Commande                    | Description                                 |
| --------------------------- | ------------------------------------------- |
| `pnpm dev`                  | Lance l'app web et le bridge en parallèle   |
| `pnpm --filter desktop dev` | Compile et ouvre l'app de bureau (Electron) |
| `pnpm build`                | Build de production de tous les packages    |
| `pnpm lint`                 | ESLint sur tout le monorepo                 |
| `pnpm typecheck`            | Vérification TypeScript                     |
| `pnpm format`               | Formate le code avec Prettier               |

> Usage personnel : vérifiez les conditions d'utilisation d'Anthropic avant toute distribution
> d'un produit utilisant un abonnement Claude.
