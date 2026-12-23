#!/usr/bin/env bash
# Tests de check-desktop-protocol.sh (#238), sur des dépôts git jetables (aucun accès réseau).
# Usage : bash scripts/check-desktop-protocol.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/check-desktop-protocol.sh"
file=packages/shared/src/domain/connection.ts
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail() {
  echo "ÉCHEC : $1"
  exit 1
}

# Commite un contenu de connection.ts dans le dépôt de travail.
commit_file() {
  mkdir -p "$(dirname "$file")"
  printf '%s\n' "$1" > "$file"
  git add "$file"
  git -c user.name=test -c user.email=test@example.invalid -c commit.gpgsign=false \
    commit -q --allow-empty -m "contenu"
}

# Constantes voisines comprises : seule PROTOCOL_VERSION doit être lue.
source_with() {
  printf 'export const PROTOCOL_VERSION = %s;\nexport const MIN_PROTOCOL_VERSION = 99;\nexport const CEO_CHAT_PROTOCOL_VERSION = 98;' "$1"
}

# scénario <nom> <contenu en production, ou « absente »> <contenu du tag> <code attendu> <texte attendu>
scenario() {
  local name=$1 production=$2 tagged=$3 expected=$4 text=$5 dir code=0 output
  dir=$(mktemp -d "$tmp/XXXXXX")
  git init -q --bare "$dir/origin.git"
  git init -q "$dir/work"
  cd "$dir/work"
  git remote add origin "$dir/origin.git"
  if [ "$production" != absente ]; then
    commit_file "$production"
    git push -q origin HEAD:refs/heads/production
  fi
  commit_file "$tagged"
  # Comme actions/checkout : HEAD détachée sur le tag, sans la branche production en local.
  git checkout -q --detach
  output=$(bash "$script" 2>&1) || code=$?
  [ "$code" -eq "$expected" ] || fail "$name : code $code au lieu de $expected. Sortie : $output"
  grep -qF -- "$text" <<< "$output" || fail "$name : « $text » absent de la sortie : $output"
  echo "ok : $name"
}

scenario "versions égales" "$(source_with 32)" "$(source_with 32)" 0 "OK"
scenario "app en retard sur le site" "$(source_with 33)" "$(source_with 32)" 0 "OK"
scenario "app en avance sur le site" "$(source_with 32)" "$(source_with 33)" 1 "v33"
scenario "comparaison numérique" "$(source_with 9)" "$(source_with 10)" 1 "v10"
scenario "branche production absente" absente "$(source_with 32)" 1 "origin/production"
scenario "version de production illisible" "export {};" "$(source_with 32)" 1 "illisible"
scenario "version du tag illisible" "$(source_with 32)" "export {};" 1 "illisible"

echo "OK : garde-fou protocole de la publication de bureau."
