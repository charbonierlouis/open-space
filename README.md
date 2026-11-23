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

| Variable                           | Rôle                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPEN_SPACE_BRIDGE_PORT`           | Port du serveur WebSocket (défaut `4317`)                                                                                                               |
| `OPEN_SPACE_ALLOWED_ORIGINS`       | Origins supplémentaires autorisées, séparées par des virgules (ex. `https://app.vercel.app`)                                                            |
| `OPEN_SPACE_BRIDGE_TOKEN`          | Fixe le token d'appairage (dev/tests) ; sinon généré et affiché à chaque démarrage                                                                      |
| `OPEN_SPACE_WORKSPACE_ROOT`        | Racine autorisée des dossiers de travail des agents (défaut `~/OpenSpace`, créée au démarrage ; `/`, le dossier personnel et ses ancêtres sont refusés) |
| `OPEN_SPACE_MAX_CONCURRENT_AGENTS` | Nombre maximal d'agents exécutés en parallèle (entier ≥ 1, défaut `3`)                                                                                  |

Le bridge refuse toute connexion dont l'`Origin` n'est pas autorisée (403), y compris les clients
sans en-tête `Origin`. Le token affiché au démarrage se colle dans l'app pour l'appairage.

**Confinement des agents** : le confinement porte sur le dossier de départ et les outils fichiers
(Read, Write, Edit, MultiEdit, NotebookEdit, Glob, Grep, LS : refus hors de la racine des espaces
de travail) ; un outil Bash autorisé dispose des droits complets de l'utilisateur (le sandbox Bash
relève de l'issue #21). N'autorisez `Bash` que pour des agents de confiance.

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
