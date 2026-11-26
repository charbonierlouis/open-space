#!/usr/bin/env bash
# Vérifie que `pnpm typecheck` est fiable seul (issue #31). Le cache turbo ne doit pas effacer
# une erreur introduite dans packages/shared :
# après un premier passage (cache chaud), une modification cassante de shared doit faire
# échouer `pnpm typecheck` et invalider le cache des tâches build/test des apps.
# Usage : bash scripts/check-turbo-cache.sh (laisse l'arbre de travail inchangé).
set -euo pipefail
cd "$(dirname "$0")/.."

file=packages/shared/src/domain/ids.ts
backup=$(mktemp)
cp "$file" "$backup"
restore() { cp "$backup" "$file"; rm -f "$backup"; }
trap restore EXIT

# Applique une mutation et s'arrête si le motif n'existe plus (script à mettre à jour), pour ne
# jamais accuser le cache turbo à tort.
mutate() { # fichier motif remplacement
  grep -qF "$2" "$1" || { echo "ÉCHEC : mutation introuvable dans $1 (« $2 ») : mettre à jour le script"; exit 1; }
  sed -i.orig "s/$2/$3/" "$1" && rm -f "$1.orig"
}

pnpm typecheck >/dev/null 2>&1 || { echo "ÉCHEC : le typecheck initial doit passer"; exit 1; }

# Modification cassante : les identifiants deviennent des nombres.
mutate "$file" "export type Id = string;" "export type Id = number;"
if pnpm typecheck >/dev/null 2>&1; then
  echo "ÉCHEC : pnpm typecheck passe malgré une erreur introduite dans packages/shared (cache turbo)"
  exit 1
fi

# Le hash des tâches typecheck, build et test de CHAQUE app doit changer quand shared change :
# sinon turbo rejouerait un résultat périmé depuis son cache.
hashes() {
  pnpm exec turbo run typecheck build test --dry=json 2>/dev/null | node -e '
    const plan = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const apps = plan.tasks.filter((t) => t.package !== "@open-space/shared");
    if (apps.length < 6) { console.error("plan turbo inattendu"); process.exit(1); }
    for (const t of apps) console.log(t.taskId + " " + t.hash);
  '
}
mutated=$(hashes)
cp "$backup" "$file"
original=$(hashes)
mutate "$file" "export type Id = string;" "export type Id = number;"
stale=$(comm -12 <(echo "$original" | sort) <(echo "$mutated" | sort) || true)
if [ -n "$stale" ]; then
  echo "ÉCHEC : ces tâches ne sont pas invalidées par une modification de packages/shared (cache turbo) :"
  echo "$stale"
  exit 1
fi

# Une erreur de type dans un composant .tsx du web (cas de la PR #29) doit aussi être vue
# par `pnpm typecheck`, sans `build`. Cible : la fenêtre partagée de la coque, composant stable
# utilisé par toutes les fenêtres (les props `title` passées en chaîne deviennent fausses).
restore
backup=$(mktemp)
web=apps/web/src/shared/ui/modal-window.tsx
cp "$web" "$backup"
file=$web
mutate "$web" "  title: string;" "  title: number;"
if pnpm typecheck >/dev/null 2>&1; then
  echo "ÉCHEC : pnpm typecheck ne détecte pas une erreur de type côté web"
  exit 1
fi

echo "OK : une modification de packages/shared invalide typecheck, build et test des apps, et le typecheck web détecte les erreurs des composants"
