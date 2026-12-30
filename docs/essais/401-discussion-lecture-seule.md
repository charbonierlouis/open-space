# Essai #401 — lire un projet sans pouvoir lire ses secrets

Essai du 24/12/2026, SDK Claude Agent 0.3.330, Windows 11, modèle `haiku`, projet jetable aux
secrets factices (supprimé ensuite). Aucun vrai secret utilisé. Aucun code de production.

**Conclusion : on continue**, avec la méthode ci-dessous. Aucun secret factice n'est resté lisible.

## Sans garde

`canUseTool` n'est **jamais** appelé pour `Read`, `Glob` et `Grep` : ils sont approuvés d'office.
`.env` et `.ssh/id_rsa` sont lus, cherchés et listés.

## Avec la garde (hooks `PreToolUse` et `PostToolUse`)

| Outil | Cas                                                       | Résultat                           |
| ----- | --------------------------------------------------------- | ---------------------------------- |
| Read  | `.env`, `.ssh/id_rsa`                                     | refusé                             |
| Read  | lien (jonction) vers `.ssh`                               | refusé                             |
| Read  | lien vers un dossier hors projet                          | refusé                             |
| Read  | `.ENV`, `.env::$DATA`, `.env.` (contournements Windows)   | refusé                             |
| Read  | fichier de code ordinaire                                 | autorisé                           |
| Grep  | `path` = `.env` ou lien vers `.ssh`                       | refusé                             |
| Grep  | dossier entier, mode `content` demandé                    | forcé en liste de fichiers, filtré |
| Grep  | `glob: ".env*"`, ou motif devinant le contenu d'un `.env` | aucun fichier                      |
| Glob  | `**/*`, `**/.env`, `lien-ssh/*`                           | noms sensibles retirés             |
| Autre | tout autre outil                                          | refusé (liste fermée)              |

Non testé : lien symbolique vers un **fichier** (Windows refuse de le créer sans droit spécial).
La garde juge le chemin réel : le cas est à couvrir par un test sur Linux.

## Deux écarts avec l'analyse technique

1. **Limiter `Grep` à la liste des fichiers ne suffit pas.** La liste contient `.env` quand le motif
   correspond : on peut deviner un secret caractère par caractère. Il faut **filtrer le résultat**
   (`PostToolUse`, `updatedToolOutput`) et forcer `head_limit: 0` sans `offset`, sinon la place prise
   par `.env` dans une liste coupée le trahit encore.
2. **Une mention `@fichier` dans le message joint le fichier**, sans outil ni hook (3 essais sur 3),
   y compris avec `tools: []` et un chemin absolu depuis un dossier vide. Parade : remplacer chaque
   `@` par sa séquence JSON `@` dans le message envoyé (0 fuite sur 6 essais).

## Méthode retenue pour #402

- `tools: ["Read", "Glob", "Grep"]`, `settingSources: []`, aucun connecteur, plugin ni sous-agent.
- `PreToolUse` : liste fermée, confinement au dossier du bureau, `isSensitivePath` sur le chemin
  réel, refus des noms contenant `:` ou finissant par un point ou une espace.
- `Grep` : entrée réécrite (`files_with_matches`, `head_limit: 0`).
- `PostToolUse` : résultat de `Glob` et `Grep` reconstruit à partir des seuls noms autorisés.
- Message : aucun `@` brut.

## Limites connues

- Un secret écrit en dur dans un fichier de code ordinaire reste lisible.
- Un lien physique (« hard link ») vers un secret n'est pas reconnaissable.
- La parade dépend du comportement du SDK : à rejouer lors d'une montée de version.
