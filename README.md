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
| `OPEN_SPACE_MAX_CONCURRENT_AGENTS` | Nombre maximal d'agents exécutés en parallèle (entier ≥ 1, défaut `3`)                                                                                                                                   |

Ces variables fonctionnent aussi avec `pnpm dev` : `apps/bridge/turbo.json` transmet au bridge
seul les variables `OPEN_SPACE_*` et celles de l'authentification Claude (`ANTHROPIC_*`,
`CLAUDE_*`), et `turbo.json` transmet au web `NEXT_PUBLIC_*` et `DATABASE_URL` (Turborepo filtre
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

Le bridge n'approuve jamais de lui-même. Pour chaque appel d'outil, il applique dans l'ordre :
confinement (refus), outil auto-approuvé (exécuté), outils interactifs `AskUserQuestion` /
`EnterPlanMode` / `ExitPlanMode` (refus : pas d'interface), sinon demande à l'utilisateur. Pendant
l'attente, l'agent passe en `waiting_permission`. Sans réponse sous 5 minutes, l'outil est refusé
(`permission.resolved` avec `timeout`) et l'agent poursuit sa tâche. Une demande est annulée
(`cancelled`) si la tâche est interrompue ou terminée. Un onglet qui se (re)connecte reçoit à
nouveau les demandes en attente.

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

`pnpm dev` et `pnpm start` n'écoutent que sur `127.0.0.1`. Sans authentification (issue #6),
l'API refuse tout hôte non local, toute écriture d'origine étrangère et répond 503 sur Vercel :
ne l'exposez pas sur le réseau.

Après un changement de `schema.ts` : `pnpm --filter @open-space/web db:generate` produit la migration
SQL à commiter (jamais `drizzle-kit push`, jamais de modification manuelle d'une migration).

Les tests (`pnpm test`) n'ont besoin d'aucune base : PGlite (Postgres en WASM) rejoue les migrations.
PGlite sérialisant les transactions, les verrous `SELECT … FOR UPDATE` ne se prouvent que sur un
vrai Postgres : `TEST_DATABASE_URL=postgres://<utilisateur>@127.0.0.1:5432/open_space_test pnpm --filter
@open-space/web test:unit drizzle-organisation.postgres` (ignoré sans la variable, donc en CI ;
**vide toutes les tables** de la base indiquée).

## Scripts

| Commande         | Description                               |
| ---------------- | ----------------------------------------- |
| `pnpm dev`       | Lance l'app web et le bridge en parallèle |
| `pnpm build`     | Build de production de tous les packages  |
| `pnpm lint`      | ESLint sur tout le monorepo               |
| `pnpm typecheck` | Vérification TypeScript                   |
| `pnpm format`    | Formate le code avec Prettier             |

> Usage personnel : vérifiez les conditions d'utilisation d'Anthropic avant toute distribution
> d'un produit utilisant un abonnement Claude.
