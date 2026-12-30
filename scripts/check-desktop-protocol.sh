#!/usr/bin/env bash
# Garde-fou de la publication de bureau (#238) : refuse de publier une app dont PROTOCOL_VERSION
# dépasse celle du site en production (branche `production`). Le site doit être déployé d'abord.
# En cas de doute (branche introuvable, version illisible), la publication est refusée.
# Usage : bash scripts/check-desktop-protocol.sh, dans un dépôt positionné sur le commit à publier.
set -euo pipefail

file=packages/shared/src/domain/connection.ts

fail() {
  # `::error::` : annotation affichée par GitHub Actions.
  echo "::error::$1"
  exit 1
}

# Version du protocole d'un commit ; vide si le fichier ou la constante est introuvable.
protocol_version() {
  { git show "$1:$file" 2>/dev/null || true; } |
    sed -nE 's/^export const PROTOCOL_VERSION = ([0-9]+);[[:space:]]*$/\1/p'
}

# Un seul commit suffit en CI (clone superficiel) ; dans un clone complet, `--depth` tronquerait
# l'historique local.
depth=()
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then depth=(--depth=1); fi

git fetch --quiet ${depth[@]+"${depth[@]}"} origin "+refs/heads/production:refs/remotes/origin/production" ||
  fail "Impossible de lire origin/production : créer la branche avant de publier (docs/deploiement.md)."

production=$(protocol_version refs/remotes/origin/production)
app=$(protocol_version HEAD)
[[ "$production" =~ ^[0-9]+$ ]] || fail "PROTOCOL_VERSION illisible sur origin/production ($file)."
[[ "$app" =~ ^[0-9]+$ ]] || fail "PROTOCOL_VERSION illisible sur le commit à publier ($file)."

if [ "$app" -gt "$production" ]; then
  fail "L'app parle le protocole v$app, le site en production v$production : mettre le site en production d'abord, puis relancer ce workflow."
fi

echo "OK : protocole v$app pour l'app, v$production pour le site en production."
