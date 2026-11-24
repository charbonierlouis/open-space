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

pnpm typecheck >/dev/null 2>&1 || { echo "ÉCHEC : le typecheck initial doit passer"; exit 1; }

# Modification cassante : les identifiants deviennent des nombres.
sed -i.orig 's/export type Id = string;/export type Id = number;/' "$file" && rm -f "$file.orig"
if pnpm typecheck >/dev/null 2>&1; then
  echo "ÉCHEC : pnpm typecheck passe malgré une erreur introduite dans packages/shared (cache turbo)"
  exit 1
fi

# Les tâches build et test des apps doivent aussi voir le changement (pas de cache hit).
for task in build test; do
  if pnpm exec turbo run "$task" --dry=json 2>/dev/null \
    | node -e '
        const plan = JSON.parse(require("fs").readFileSync(0, "utf8"));
        const apps = plan.tasks.filter((t) => t.package !== "@open-space/shared" && t.task === process.argv[1]);
        const deps = apps.every((t) => (t.dependencies ?? []).some((d) => d.startsWith("@open-space/shared#")));
        process.exit(deps ? 0 : 1);
      ' "$task"; then
    :
  else
    echo "ÉCHEC : la tâche $task des apps ne dépend pas de packages/shared (cache turbo)"
    exit 1
  fi
done

# Une erreur de type dans un composant .tsx du web (cas de la PR #29) doit aussi être vue
# par `pnpm typecheck`, sans `build`.
restore
backup=$(mktemp)
web=apps/web/src/features/bridge-connection/ui/bridge-status-view.ts
cp "$web" "$backup"
file=$web
sed -i.orig 's/protocol: string | null/protocol: string/' "$web" && rm -f "$web.orig"
if pnpm typecheck >/dev/null 2>&1; then
  echo "ÉCHEC : pnpm typecheck ne détecte pas une erreur de type côté web"
  exit 1
fi

echo "OK : une modification de packages/shared invalide typecheck, build et test des apps, et le typecheck web détecte les erreurs des composants"
