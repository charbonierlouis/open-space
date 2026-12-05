#!/usr/bin/env bash
# Vérifie que Turborepo transmet bien les variables d'environnement utiles aux tâches (issue #62).
# Turborepo 2 lance les tâches en mode strict : une variable non déclarée dans turbo.json est
# filtrée en silence. Sans déclaration, `OPEN_SPACE_WORKSPACE_ROOT=~/Documents pnpm dev` démarrait
# le bridge sur la racine par défaut, et `ANTHROPIC_API_KEY` n'atteignait pas le SDK.
#
# 1. Contrôle réel : démarre `turbo run dev --filter open-space-bridge` avec une racine et un port
#    dédiés, puis vérifie que le bridge les affiche.
# 2. Contrôle de configuration (`--dry=json`) : les familles de variables attendues sont bien
#    transmises à chaque tâche.
# Usage : bash scripts/check-turbo-env.sh (ne laisse aucun processus ni fichier derrière lui).
set -euo pipefail
cd "$(dirname "$0")/.."
export TURBO_TELEMETRY_DISABLED=1

# Chemin réel : le bridge affiche la racine après résolution des liens (macOS : /var → /private/var).
root=$(cd "$(mktemp -d)" && pwd -P)
log=$(mktemp)
# Port libre attribué par le système (évite une collision avec un port déjà pris).
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
pid=""
cleanup() {
  if [ -n "$pid" ]; then
    # Le bridge tourne sous turbo → pnpm → tsx : on arrête tout le groupe de processus.
    kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
    # Attend la fin de TOUT le groupe (tsx, bridge), pas seulement du chef ; force au bout de 10 s.
    for _ in $(seq 1 20); do
      kill -0 -- "-$pid" 2>/dev/null || break
      sleep 0.5
    done
    kill -9 -- "-$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$root" "$log"
}
trap cleanup EXIT

fail() { echo "ÉCHEC : $1"; exit 1; }

# --- 1. Contrôle réel : la racine et le port parviennent au bridge ---------------------------
# --log-order=stream : en CI, turbo regroupe sinon la sortie d'une tâche jusqu'à sa fin, ce qui
# n'arrive jamais pour `dev` (aucune ligne visible, faux échec).
set -m # le processus lancé devient chef de son propre groupe (pour l'arrêter proprement)
OPEN_SPACE_WORKSPACE_ROOT="$root" OPEN_SPACE_BRIDGE_PORT="$port" \
  npx turbo run dev --filter open-space-bridge --ui=stream --log-order=stream >"$log" 2>&1 &
pid=$!
set +m

for _ in $(seq 1 120); do
  grep -q "Racine des espaces de travail" "$log" && break
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.5
done

grep -q "Racine des espaces de travail" "$log" || {
  cat "$log"
  fail "le bridge n'a pas démarré sous turbo"
}
grep -qF "Racine des espaces de travail : $root" "$log" ||
  fail "OPEN_SPACE_WORKSPACE_ROOT n'atteint pas le bridge sous turbo (vu : $(grep 'Racine' "$log"))"
grep -qF "Écoute sur ws://127.0.0.1:$port" "$log" ||
  fail "OPEN_SPACE_BRIDGE_PORT n'atteint pas le bridge sous turbo (vu : $(grep 'Écoute' "$log"))"

# --- 2. Contrôle de configuration : variables transmises à chaque tâche ----------------------
# plan_has <tâche> <variable> <champ> : la variable correspond à un motif du champ (env/passThroughEnv).
plan_has() {
  npx turbo run "${1#*#}" --filter "${1%%#*}" --dry=json 2>/dev/null | node -e '
    const [taskId, name, field] = process.argv.slice(1);
    const plan = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const task = plan.tasks.find((t) => t.taskId === taskId);
    if (!task) { console.error(`tâche introuvable : ${taskId}`); process.exit(2); }
    const patterns = task.environmentVariables.specified[field] ?? [];
    const match = (p) => p === name || (p.endsWith("*") && name.startsWith(p.slice(0, -1)));
    process.exit(patterns.some(match) ? 0 : 1);
  ' "$1" "$2" "$3"
}

# passes <tâche> <variable> : la tâche doit voir la variable (passThroughEnv, env, ou motif « * »).
passes() {
  npx turbo run "${1#*#}" --filter "${1%%#*}" --dry=json 2>/dev/null | node -e '
    const [taskId, name] = process.argv.slice(1);
    const plan = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const task = plan.tasks.find((t) => t.taskId === taskId);
    if (!task) { console.error(`tâche introuvable : ${taskId}`); process.exit(2); }
    const s = task.environmentVariables.specified;
    const patterns = [...(s.env ?? []), ...(s.passThroughEnv ?? [])];
    const match = (p) => p === name || (p.endsWith("*") && name.startsWith(p.slice(0, -1)));
    process.exit(task.envMode === "loose" || patterns.some(match) ? 0 : 1);
  ' "$1" "$2"
}

# in_hash <tâche> <variable> : la variable est déclarée dans `env` (sa valeur entre dans le hash).
in_hash() {
  plan_has "$1" "$2" env || fail "$2 doit être dans « env » de la tâche $1 (clé de cache, turbo.json)"
}

# absent <tâche> <variable> : la tâche ne doit PAS voir la variable.
absent() {
  passes "$1" "$2" && fail "$2 ne doit pas être transmise à la tâche $1 (turbo.json)" || true
}

check() { # tâche variable...
  local task=$1
  shift
  for name in "$@"; do
    passes "$task" "$name" || fail "$name n'est pas transmise à la tâche $task (turbo.json)"
  done
}

# Bridge : configuration documentée dans le README, authentification du Claude Agent SDK.
check "open-space-bridge#dev" OPEN_SPACE_WORKSPACE_ROOT OPEN_SPACE_BRIDGE_TOKEN \
  OPEN_SPACE_ALLOWED_ORIGINS OPEN_SPACE_MAX_CONCURRENT_AGENTS ANTHROPIC_API_KEY \
  CLAUDE_CODE_OAUTH_TOKEN
# Coque de bureau (#79) : mêmes variables que le bridge qu'elle héberge, plus l'URL de l'app web.
# (la racine des espaces de travail est celle des réglages de la coque : pas transmise)
check "desktop#dev" OPEN_SPACE_WEB_URL OPEN_SPACE_ALLOWED_ORIGINS \
  OPEN_SPACE_BRIDGE_PORT ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN
# Web : port du bridge exposé au navigateur, base de données, comptes (Clerk, #76) et utilisateur
# de développement sans Clerk.
check "@open-space/web#dev" NEXT_PUBLIC_BRIDGE_PORT DATABASE_URL CLERK_SECRET_KEY \
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY OPEN_SPACE_DEV_USER_ID
check "@open-space/web#build" NEXT_PUBLIC_BRIDGE_PORT NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
# Tests Postgres opt-in : la variable doit faire partie de la clé de cache (sinon un résultat
# obtenu sans base est rejoué et les tests Postgres sont sautés en silence).
check "@open-space/web#test" TEST_DATABASE_URL
in_hash "@open-space/web#test" TEST_DATABASE_URL
# Essai Chromium du bridge (#120) : l'exécutable et le réglage du bac à sable doivent atteindre les
# tests, et faire partie de la clé de cache (sinon un résultat « essai ignoré » est rejoué).
check "open-space-bridge#test" OPEN_SPACE_BROWSER_EXECUTABLE OPEN_SPACE_BROWSER_NO_SANDBOX
in_hash "open-space-bridge#test" OPEN_SPACE_BROWSER_EXECUTABLE
in_hash "open-space-bridge#test" OPEN_SPACE_BROWSER_NO_SANDBOX
# Les identifiants Claude ne concernent que le bridge : jamais transmis au serveur web.
absent "@open-space/web#dev" ANTHROPIC_API_KEY
absent "@open-space/web#dev" CLAUDE_CODE_OAUTH_TOKEN
# La clé secrète Clerk ne concerne que le web : jamais transmise au bridge.
absent "open-space-bridge#dev" CLERK_SECRET_KEY
absent "desktop#dev" CLERK_SECRET_KEY

echo "OK : turbo transmet les variables d'environnement attendues (racine, port, SDK, web, tests)."
