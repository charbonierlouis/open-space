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
