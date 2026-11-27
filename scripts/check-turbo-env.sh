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

root=$(mktemp -d)
log=$(mktemp)
port=$((40000 + RANDOM % 20000))
pid=""
cleanup() {
  if [ -n "$pid" ]; then
    # Le bridge tourne sous turbo → pnpm → tsx : on arrête tout le groupe de processus.
    kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$root" "$log"
}
trap cleanup EXIT

fail() { echo "ÉCHEC : $1"; exit 1; }

# --- 1. Contrôle réel : la racine et le port parviennent au bridge ---------------------------
set -m # le processus lancé devient chef de son propre groupe (pour l'arrêter proprement)
OPEN_SPACE_WORKSPACE_ROOT="$root" OPEN_SPACE_BRIDGE_PORT="$port" \
  npx turbo run dev --filter open-space-bridge --ui=stream >"$log" 2>&1 &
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
# Web : port du bridge exposé au navigateur, base de données.
check "@open-space/web#dev" NEXT_PUBLIC_BRIDGE_PORT DATABASE_URL
check "@open-space/web#build" NEXT_PUBLIC_BRIDGE_PORT
# Tests Postgres opt-in.
check "@open-space/web#test" TEST_DATABASE_URL

echo "OK : turbo transmet les variables d'environnement attendues (racine, port, SDK, web, tests)."
