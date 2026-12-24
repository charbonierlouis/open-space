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
  # HEAD détachée sur le commit à publier, comme sur un tag.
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

# Lancé à la main dans un clone complet, le script ne doit pas tronquer l'historique local.
cd "$(mktemp -d "$tmp/XXXXXX")"
git init -q --bare origin.git
git init -q work
cd work
git remote add origin ../origin.git
commit_file "$(source_with 31)"
commit_file "$(source_with 32)"
git push -q origin HEAD:refs/heads/production
commit_file "$(source_with 33)"
git push -q origin HEAD:refs/heads/publication
bash "$script" > /dev/null 2>&1 || true
[ "$(git rev-parse --is-shallow-repository)" = false ] || fail "clone complet devenu superficiel"
[ "$(git rev-list --count HEAD)" -eq 3 ] || fail "historique local tronqué"
echo "ok : clone complet laissé complet"

# Clone superficiel d'un seul commit, comme actions/checkout.
cd ..
git clone -q --no-local --depth=1 --branch publication origin.git checkout
cd checkout
[ "$(git rev-parse --is-shallow-repository)" = true ] || fail "le clone de test devrait être superficiel"
code=0
output=$(bash "$script" 2>&1) || code=$?
[ "$code" -eq 1 ] || fail "clone superficiel : code $code au lieu de 1. Sortie : $output"
grep -qF "v33" <<< "$output" || fail "clone superficiel : sortie inattendue : $output"
echo "ok : clone superficiel (actions/checkout)"

echo "OK : garde-fou protocole de la publication de bureau."
