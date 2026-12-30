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

Tous les packages du workspace (`apps/web`, `apps/bridge`, `apps/desktop`, `packages/shared`) sont
couverts par ces commandes (Turborepo découvre `apps/*`) ; la coque de bureau (#79) n'a pas besoin du
binaire Electron pour lint, typecheck, build ni test.

`pnpm test` lance `turbo run test` : chaque package qui définit un script `test` est testé,
les autres sont ignorés. Il impose aussi le seuil de couverture de `domain` et `application`
(voir `docs/architecture.md`). `pnpm lint` vérifie la règle de dépendance entre couches.

Si la modification touche `turbo.json`, les scripts `typecheck` / `build` / `test` ou la
configuration TypeScript, lancer aussi `pnpm check:typecheck` : il vérifie qu'une erreur introduite
dans `packages/shared` ou dans un composant web fait bien échouer `pnpm typecheck` malgré le cache
turbo (l'arbre de travail est restauré à la fin).

Si la modification touche `turbo.json`, une variable d'environnement lue par le bridge ou le web,
ou les scripts `dev`, lancer aussi `pnpm check:env` : il vérifie que Turborepo (mode strict)
transmet bien les variables attendues aux tâches (`OPEN_SPACE_*`, authentification du SDK,
`NEXT_PUBLIC_*`, `DATABASE_URL`, `TEST_DATABASE_URL`).

Si la modification touche `scripts/check-desktop-protocol.sh` ou la déclaration de `PROTOCOL_VERSION`,
lancer aussi `pnpm check:desktop-protocol` (garde-fou de la publication de bureau). La CI lance les
trois contrôles.

## En cas d'échec

1. `format:check` : lancer `pnpm format`, puis relancer.
2. Autres échecs : lire l'erreur, corriger la cause réelle, relancer la commande qui a échoué
   puis toute la séquence.
3. Interdit : désactiver une règle ESLint (en particulier les règles d'architecture : si elle
   bloque, le code est dans la mauvaise couche), baisser un seuil de couverture, ajouter
   `@ts-ignore` / `any` pour faire taire une erreur, sauter ou supprimer un test.

## Sortie

Tableau : étape → ✅ / ❌ (avec l'extrait d'erreur pertinent si ❌). Si `.github/workflows/ci.yml`
a changé, s'aligner dessus et le signaler.
