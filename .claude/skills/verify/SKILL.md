---
name: verify
description: Rejoue localement exactement les étapes de la CI GitHub (format, lint, typecheck, build, tests). Une issue n'est terminée que si /verify passe. À utiliser avant tout commit ou PR.
---

# /verify

Lancer, depuis la racine du dépôt, dans cet ordre, en s'arrêtant au premier échec :

```bash
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

`pnpm test` lance `turbo run test` : chaque package qui définit un script `test` est testé,
les autres sont ignorés.

## En cas d'échec

1. `format:check` : lancer `pnpm format`, puis relancer.
2. Autres échecs : lire l'erreur, corriger la cause réelle, relancer la commande qui a échoué
   puis toute la séquence.
3. Interdit : désactiver une règle ESLint, ajouter `@ts-ignore` / `any` pour faire taire une
   erreur, sauter ou supprimer un test.

## Sortie

Tableau : étape → ✅ / ❌ (avec l'extrait d'erreur pertinent si ❌). Si `.github/workflows/ci.yml`
a changé, s'aligner dessus et le signaler.
