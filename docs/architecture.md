# ADR 0001 — Clean Architecture, DDD et TDD

- **Statut** : accepté (issue #24)
- **Date** : 2026-11-23
- **Mise en œuvre** : #25 (bridge), #26 (web)

## Contexte

Open Space a grandi vite autour de quelques gros fichiers : `apps/bridge/src/agent-runner.ts`
(≈ 600 lignes) mélange règles métier (une tâche par agent, capacité, cycle de vie d'une demande de
permission), appels au SDK Claude, minuteries, `randomUUID` et format des événements WebSocket ;
`apps/web/src/lib/bridge/client.ts` mélange machine à états de la connexion, politique de
reconnexion et API `WebSocket` du navigateur. Les tests existent mais passent presque tous par le SDK
simulé ou un vrai serveur `ws` : ils sont lents à écrire, et une règle métier ne se teste pas seule.

Le projet est développé par des agents : il faut des frontières **vérifiées par la machine** (lint,
seuil de couverture), pas seulement documentées.

## Décision

1. **Quatre couches** par app, avec une règle de dépendance unique, vérifiée par ESLint.
2. **Bounded contexts** explicites et un **langage ubiquitaire** (tableau ci-dessous).
3. `packages/shared` est découpé en **shared kernel** (`domain/`) et **contrats de transport**
   (`contracts/`, les DTO du protocole WebSocket).
4. Toute dépendance technique (SDK Claude, `ws`, système de fichiers, horloge, aléa, stockage
   navigateur) passe par un **port** défini en `application`, implémenté par un **adapter**.
5. **TDD** obligatoire pour `domain` et `application`, avec un seuil de couverture de 90 % imposé par
   `pnpm test`.
6. Migration progressive (**strangler**), comportement inchangé, dans #25 et #26.

## Couches et règle de dépendance

```
 interface (bridge) / ui + src/app (web)      infrastructure
 serveur ws, parsing, React, routes           SDK Claude, node:fs, crypto, timers,
 (adapters entrants : DTO ⇄ domaine)          localStorage, WebSocket (adapters sortants)
              │ appelle                                │ implémente les ports
              ▼                                        ▼
 ┌─────────────────────────────────────────────────────────────────────┐
 │ application : cas d'usage (AssignTask, RespondToPermission…) + ports│
 └──────────────────────────────────┬──────────────────────────────────┘
                                    │ utilise
                                    ▼
 ┌─────────────────────────────────────────────────────────────────────┐
 │ domain : entités, objets-valeur, politiques, événements (TS pur)    │
 └──────────────────────────────────┬──────────────────────────────────┘
                                    ▼
                  @open-space/shared/domain (shared kernel)
```

Les flèches vont toujours vers le domaine. **Jamais l'inverse.**

| Couche                | Peut importer (liste blanche stricte)                                                                                                                                                                                                 | Interdit (lint)                                                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `domain`              | relatifs **résolus** dans `domain` (bridge : `src/domain/**` ; web : `src/features/*/domain/**`), web : `@/features/<ctx>/domain/…`, `@open-space/shared…`, `vitest` et `src/testing/**` (tests uniquement)                           | tout le reste : toute bibliothèque tierce (y compris `react-hook-form`, `zod`…), SDK, `ws`, **tout** module Node (y compris `node:path`) ; autres couches ; `import()` dynamique ; globals et appels à effet (voir ci-dessous) ; bridge : `Buffer` aussi     |
| `application`         | relatifs **résolus** dans `domain` ou `application`, web : `@/features/<ctx>/(domain\|application)/…`, `@open-space/shared…`, `vitest` et `src/testing/**` (tests uniquement), bridge : `node:path` et `node:path/posix` (calcul pur) | tout le reste : SDK, `ws`, tout autre module Node (`node:crypto`, `node:fs`…), React, Next, toute bibliothèque tierce ; `infrastructure` / `interface` / `ui` / code non migré ; `import()` dynamique ; globals et appels à effet ; `vi.mock` dans les tests |
| `infrastructure`      | tout ce qui précède + bibliothèques techniques                                                                                                                                                                                        | (convention) `interface` / `ui`                                                                                                                                                                                                                              |
| `interface` / `ui`    | tout ce qui précède                                                                                                                                                                                                                   | —                                                                                                                                                                                                                                                            |
| racine de composition | tout (`apps/bridge/src/composition.ts` et `index.ts`, `compose-bridge-connection.ts` côté web)                                                                                                                                        | —                                                                                                                                                                                                                                                            |

**Globals et appels à effet**, interdits dans `domain` et `application` (bridge et web) : `process`,
`setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `setImmediate`, `clearImmediate`,
`queueMicrotask`, `console`, `crypto`, `performance`, `fetch`, `Date.now()`, `Math.random()`,
`new Date()` **sans argument** (`new Date(instant)` reste permis) ; côté web, en plus, les API du
navigateur (`window`, `document`, `navigator`, `location`, `localStorage`, `sessionStorage`,
`WebSocket`, `indexedDB`, y compris via `globalThis.` / `self.`). Ils passent par des ports (`Clock`,
`Scheduler`, `Logger`, `IdGenerator`, `Random`…).

Dans les deux couches internes, `@open-space/shared/contracts` est aussi interdit (DTO de transport,
voir plus bas), de même que l'import racine `@open-space/shared` côté bridge (il réexporte les
contrats) : le cœur importe `@open-space/shared/domain`.

### Garde-fous automatiques

- **Lint** (`pnpm lint`, en CI), par `files` :
  - `layers/allowed-imports`, règle locale (`tooling/eslint/layer-boundaries.mjs`, sans dépendance,
    partagée par les deux configurations) : **liste blanche**. Un import relatif est **résolu**
    (`path.resolve(dirname(fichier), source)`) et sa cible doit rester dans une couche permise :
    `../../tool-guard` depuis `src/domain/sessions/` est refusé même sans nom de couche. Un
    spécificateur non relatif doit correspondre à un motif autorisé. Couvre `import`, `export … from`,
    `import x = require()` et `import("x").T` dans les types ;
  - `no-restricted-imports` (motifs `regex` sur le spécificateur) : messages explicites pour les cas
    fréquents (SDK, `ws`, Node, React, Next, couche supérieure, `contracts`) ;
  - `no-restricted-globals`, `no-restricted-properties`, `no-restricted-syntax` (`new Date()` sans
    argument, `ImportExpression` : tout `import()` dynamique est refusé) ;
  - `vi.mock` interdit dans `**/application/**/*.test.{ts,tsx}` (doubles de ports à la place).
  - **Doubles de tests** (bridge et web) : les fichiers `**/*.test.ts` de `domain/` et `application/`
    peuvent importer `src/testing/**` (faux en mémoire des ports : `FakeAgentSessionLauncher`,
    `InMemoryWorkspaceFileSystem`, `RecordingEventPublisher`…). Le code de **production** de ces
    couches ne le peut pas (la règle `layers/allowed-imports` a un bloc dédié aux tests dans
    `eslint.config.mjs`). `src/testing/**` est hors du seuil de couverture et ne contient que des doubles
    en mémoire : un bloc de règle dédié lui interdit d'importer infrastructure, interface ou SDK
    (les assemblages de bout en bout vivent à côté des tests serveur, `interface/ws/testing/`).
  - `import type` d'un module interdit est **aussi refusé** (volontaire : un type d'adapter ou de
    bibliothèque dans le cœur est déjà un couplage).
  - Fichiers : bridge et shared dans `eslint.config.mjs` (racine) — `apps/bridge/src/domain/**`,
    `apps/bridge/src/application/**`, `packages/shared/**` (aucun import non relatif),
    `packages/shared/src/domain/**` (relatifs résolus dans `shared/src/domain` uniquement) ; web dans
    `apps/web/eslint.config.mjs` — `src/**/domain/**`, `src/**/application/**`. Le code hors de ces
    dossiers (code actuel non migré) n'est pas concerné.
- **Couverture** (`pnpm test` = `vitest run --coverage`) : seuil 90 % (lignes, branches, fonctions,
  instructions) sur `apps/bridge/src/{domain,application}/**` et
  `apps/web/src/**/{domain,application}/**/*.{ts,tsx}`. Tous les fichiers de ces dossiers comptent, même ceux
  qu'aucun test n'importe. Tant que ces dossiers sont vides, le seuil passe (0/0).
  `packages/shared/src/domain` ne contient que des types et des constantes : il recevra un script
  `test` et le même seuil dans #25 si des fonctions y entrent.
- **Interdit** : désactiver une de ces règles (`eslint-disable`), baisser le seuil, exclure un fichier
  de la couverture pour passer. Si une règle bloque, le code est dans la mauvaise couche.

## Bounded contexts

| Contexte                   | Responsabilité                                                                                                                        | Où                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **Sessions d'agents**      | Exécuter une tâche par un agent : une session par agent, capacité, cycle de vie (démarrée → terminée/échouée), activité, consommation | bridge (cœur), web (affichage)      |
| **Permissions**            | Décider du sort d'un appel d'outil (confinement, outils interactifs, auto-approbation, demande), cycle de vie d'une demande           | bridge (cœur), web (modale à venir) |
| **Espace de travail**      | Racine autorisée, dossier de travail d'une tâche, confinement des chemins, fichiers auto-exécutés, `.git`                             | bridge                              |
| **Connexion app ↔ bridge** | Appairage (token), poignée de main, version du protocole, `Origin`, battement, reconnexion                                            | bridge et web                       |
| _Organisation_ (à venir)   | Bureaux, agents, tâches côté app (recrutement, affectation, stockage)                                                                 | web (issues `[Data]`)               |
| **Scène du bureau**        | Présentation 3D de l'Organisation : disposition des postes d'un bureau, pièce, bornes de la caméra isométrique                        | web (`features/office-scene`)       |

Les contextes communiquent par des **événements de domaine** à l'intérieur d'une app, et par le
**protocole** (contrats) entre apps.

### Langage ubiquitaire

| Terme (FR)                       | Identifiant                                                                                    | Contexte          | Définition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bureau                           | `Office`                                                                                       | Organisation      | Groupe d'agents partageant un dossier de travail et un nombre de places                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Agent                            | `Agent`                                                                                        | Organisation      | Employé virtuel : rôle, prompt système, outils, politique d'approbation, modèle                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Poste                            | `Workstation`                                                                                  | Scène du bureau   | Bureau, chaise et écran d'un agent dans la scène ; un poste par place (`Office.seats`), borné à 3–6                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Disposition du bureau            | `OfficeLayout`, `computeOfficeLayout`                                                          | Scène du bureau   | Postes placés en grille et pièce qui les contient, calculés depuis `Office.seats` (fonction pure)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Pièce                            | `RoomDimensions`                                                                               | Scène du bureau   | Largeur, profondeur et hauteur de mur de la pièce, dérivées de la grille de postes                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Bornes de caméra                 | `CameraBounds`, `computeCameraBounds`, `panCorrection`                                         | Scène du bureau   | Zoom, déplacement (limité à la pièce) et rotation permis à la caméra isométrique                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Règle 3 à 6 postes               | `clampWorkstationCount`                                                                        | Scène du bureau   | Le nombre de postes affichés est **borné** (jamais d'erreur) entre `MIN_WORKSTATIONS` et `MAX_WORKSTATIONS`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Tâche                            | `Task`, `taskId`                                                                               | Sessions          | Travail confié à un agent par un prompt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Spécification de session         | `SessionSpec` (DTO : `AgentSessionConfig`)                                                     | Sessions          | Ce que le bridge sait d'un agent (il est sans état) : reçu avec chaque affectation, traduit du DTO par le parseur                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Session d'agent                  | `AgentSession`                                                                                 | Sessions          | Exécution d'une tâche par un agent via le SDK ; au plus une par agent                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Affecter / refus d'affectation   | `assign`, `TaskRejectionReason`                                                                | Sessions          | Démarrer une session ; refus typé (`agent_busy`, `task_already_running`, `capacity_reached`, `invalid_working_directory`)                                                                                                                                                                                                                                                                                                                                                                                                             |
| Capacité                         | `maxConcurrentAgents`                                                                          | Sessions          | Nombre maximal de sessions simultanées (sessions interrompues pas encore arrêtées comprises)                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Interrompre                      | `interrupt`                                                                                    | Sessions          | Arrêter la tâche en cours (`task.failed` / `interrupted`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Échec                            | `TaskFailureReason`                                                                            | Sessions          | `interrupted`, `max_turns`, `execution_error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Activité                         | `AgentActivity`                                                                                | Sessions          | Ce que fait l'agent (`thinking`, `reading`, `editing`, `waiting_permission`…), pilote l'animation                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Consommation                     | `TaskUsage`                                                                                    | Sessions          | Tokens, coût, durée, nombre de tours                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Outil / appel d'outil            | `tool`, `ToolUse`, `toolUseId`                                                                 | Permissions       | Action demandée par l'agent (Read, Bash…), identifiée par le SDK                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Outils autorisés                 | `allowedTools`                                                                                 | Permissions       | Outils exécutés sans demande                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Politique d'approbation          | `ToolApprovalPolicy` (`ask_always`, `auto_read_only`)                                          | Permissions       | Sort des outils hors `allowedTools`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Outils en lecture seule          | `READ_ONLY_TOOLS`                                                                              | Permissions       | Read, Glob, Grep, LS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Outils auto-approuvés            | `autoApprovedTools`                                                                            | Permissions       | `allowedTools` + lecture seule si `auto_read_only`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Décision d'outil                 | `ToolDecision` (`deny` / `ask` / `none`)                                                       | Permissions       | Résultat de la garde (`decideToolUse`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Demande de permission            | `PermissionRequest`, `requestId`                                                               | Permissions       | Question posée à l'utilisateur ; expire après `PERMISSION_TIMEOUT_MS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Issue d'une demande              | `PermissionOutcome`                                                                            | Permissions       | `allowed`, `denied`, `timeout`, `cancelled` ; la première l'emporte                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Racine des espaces de travail    | `workspaceRoot`                                                                                | Espace de travail | Dossier sous lequel tout dossier de travail doit se trouver ; jamais `/`, le dossier personnel ou un ancêtre                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Dossier de travail               | `workingDirectory`, `cwd`                                                                      | Espace de travail | Dossier d'une tâche, réel (liens suivis), dans la racine                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Confinement                      | `checkConfinement`, `isInside`                                                                 | Espace de travail | Refus définitif d'un outil fichier visant un chemin hors du dossier de travail                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Fichiers auto-exécutés           | `AUTO_EXECUTED_PATHS`                                                                          | Espace de travail | `.envrc`, `.vscode`… : écriture toujours soumise à l'utilisateur                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Appairage / token d'appairage    | `pairing`, `token`                                                                             | Connexion         | Secret affiché par le bridge, saisi dans l'app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Poignée de main                  | `app.hello` / `bridge.hello`                                                                   | Connexion         | Authentification de la connexion dans `HANDSHAKE_TIMEOUT_MS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Refus d'appairage                | `RejectionReason`                                                                              | Connexion         | `invalid_token`, `protocol_mismatch`, `handshake_timeout`, `invalid_message`                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Origine autorisée                | `allowedOrigins`                                                                               | Connexion         | `Origin` HTTP acceptée à l'upgrade (comparaison exacte)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Version du protocole             | `PROTOCOL_VERSION`, `ProtocolVersion`                                                          | Connexion         | Version attendue des deux côtés ; un écart donne `protocol_mismatch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Battement                        | `heartbeat`                                                                                    | Connexion         | Preuve de vie ; au-delà de `HEARTBEAT_TIMEOUT_MS` sans message, connexion morte                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Commande vers le bridge          | `BridgeCommand` (`Authenticate`…)                                                              | Connexion (web)   | Ce que le cœur web demande au bridge ; l'adapter de transport la traduit en `AppCommand`                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Reconnexion                      | `computeBackoff`, `attempt`                                                                    | Connexion         | Backoff exponentiel plafonné avec jitter ; jamais après un refus fatal                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Admission / connexion en attente | `admitConnection`, `AdmissionDecision`, `MAX_PENDING_CONNECTIONS`, `MAX_PREAUTH_MESSAGE_BYTES` | Connexion         | Connexion ouverte mais pas encore appairée. Invariants : au plus 8 en attente (la suivante reçoit `try_again_later`, close 1013, sans consommer de place) ; message limité à 4 Ko avant appairage (1009), 1 Mo après. Un refus libère la place aussitôt et le socket est coupé après un court délai. Limites assumées : le contrôle des 4 Ko a lieu après réception (jusqu'à 1 Mo lu par connexion, 8 Mo au plus) ; un processus local peut occuper les 8 places (hors modèle de menace : il tourne avec les droits de l'utilisateur) |
| Événement / commande (transport) | `BridgeEvent`, `AppCommand`                                                                    | contrats          | DTO JSON du protocole, discriminés par `type`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Événement de domaine             | `DomainEvent` (`TaskStarted`…)                                                                 | tous              | Fait métier interne, sans contrainte de transport (pas de troncature)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Éléments DDD du code

| Contexte          | Agrégats / entités                                                                                                                                                                                                                                              | Objets-valeur                                                                                    | Politiques (services de domaine)                                                                                                          | Événements de domaine                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Sessions          | `SessionPool` (racine : sessions actives + agents en arrêt ; `start` refuse ce qu'`admit` refuserait, seule voie de création et de fin d'une session, `markStopping` exige une session terminée) ; `AgentSession` (`finished` garantit un seul événement final) | `SessionSpec`, `TaskUsage`, `AgentActivity`, `TaskRejectionReason`, `TaskFailureReason`          | ordre des refus d'`assign` ; activité d'un appel d'outil (`describeToolUse`) ; activité après résolution d'une demande                    | `TaskStarted`, `TaskRejected`, `TaskCompleted`, `TaskFailed`, `AgentActivityChanged`, `AgentSpoke`, `ToolUsed`, `ToolResultReceived` |
| Permissions       | `PermissionRequest` (règle « la première issue l'emporte », `settle`), rattachée à une `AgentSession`                                                                                                                                                           | `ToolApprovalPolicy`, `ToolDecision`, `PermissionOutcome`                                        | garde d'outil (`decideToolUse` : confinement → fichier auto-exécuté → outil interactif → auto-approuvé → demande) ; `autoApprovedTools`   | `PermissionRequested`, `PermissionResolved`                                                                                          |
| Espace de travail | —                                                                                                                                                                                                                                                               | `WorkspaceRoot` (invariants de `assertWorkspaceRootAllowed`), `WorkingDirectory`, `PathSegments` | appartenance d'un chemin (`isInside`), interdits `.git` et `AUTO_EXECUTED_PATHS`, catalogue des outils fichiers (`FILE_TOOL_PATH_FIELDS`) | —                                                                                                                                    |
| Connexion         | bridge : `Handshake` (ordre `invalid_message` → `protocol_mismatch` → `invalid_token`) ; web : `BridgeConnection` (`BridgeState`)                                                                                                                               | `PairingToken`, `ProtocolVersion`, `Pairing` (token + port), `RejectionReason`                   | refus fatal ou non (`invalid_token`, `protocol_mismatch`) ; backoff                                                                       | web : `ConnectionEstablished`, `PairingRejected`, `ConnectionLost`                                                                   |
| Scène du bureau   | — (`Workstation` est une donnée de disposition, sans identité métier propre)                                                                                                                                                                                    | `OfficeLayout`, `Workstation`, `RoomDimensions`, `CameraBounds`, `PanLimits`                     | `clampWorkstationCount` (3 à 6 postes), `computeOfficeLayout`, `computeCameraBounds`, `panCorrection`, `fitZoom`                          | —                                                                                                                                    |

## Shared kernel et contrats de transport

`packages/shared` reste **un seul package** (pas de nouveau package, toujours zéro dépendance), découpé
en deux sous-chemins exportés :

```
packages/shared/src/
  domain/          → @open-space/shared/domain     (shared kernel)
    ids.ts           Id
    sessions.ts      AgentActivity, TaskUsage, TaskRejectionReason, TaskFailureReason,
                     DEFAULT_MAX_CONCURRENT_AGENTS
    permissions.ts   ToolApprovalPolicy, READ_ONLY_TOOLS, PermissionOutcome, PERMISSION_TIMEOUT_MS
    organisation.ts  Office, Agent, Task, TaskStatus
    connection.ts    RejectionReason, PROTOCOL_VERSION, HANDSHAKE_TIMEOUT_MS,
                     HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_MS
    index.ts
  contracts/       → @open-space/shared/contracts  (DTO du protocole WebSocket)
    protocol.ts      BridgeEvent, AppCommand, BridgeEventType, AppCommandType, AgentSessionConfig,
                     BRIDGE_CLOSE_CODES, APP_COMMAND_TYPES, BRIDGE_EVENT_TYPES,
                     DEFAULT_BRIDGE_PORT, DEFAULT_ALLOWED_ORIGINS, MAX_EVENT_TEXT_LENGTH,
                     MAX_PERMISSION_*_LENGTH ; réexporte PROTOCOL_VERSION, HANDSHAKE_TIMEOUT_MS,
                     HEARTBEAT_INTERVAL_MS et HEARTBEAT_TIMEOUT_MS depuis domain/connection.ts
    index.ts
  index.ts         réexporte les deux (compatibilité pendant la migration, supprimé à la fin)
```

- **Domaine partagé** : concepts que les deux apps doivent nommer pareil (raisons de refus, issues,
  activités). Les DTO s'y réfèrent.
- **Contrats** : forme des messages, limites de transport (`MAX_EVENT_TEXT_LENGTH`, troncature,
  champs `truncated`), constantes de connexion. Ils ne sont utilisés qu'aux frontières : `interface`
  et `infrastructure`. Un événement de domaine garde par exemple l'entrée **intégrale** d'un outil ;
  c'est l'adapter qui tronque pour le transport.
- **Constantes dont le cœur a besoin** : `PROTOCOL_VERSION` (règle `protocol_mismatch` de la poignée
  de main), `HANDSHAKE_TIMEOUT_MS`, `HEARTBEAT_TIMEOUT_MS` (chien de garde web, refus
  `handshake_timeout`), `HEARTBEAT_INTERVAL_MS` (dont `HEARTBEAT_TIMEOUT_MS` dérive : le domaine
  ne pouvant pas importer `contracts/`, la période vit avec le délai) et
  `DEFAULT_MAX_CONCURRENT_AGENTS` (capacité par défaut) vont dans
  `shared/domain` (`connection.ts`, `sessions.ts`), **pas** injectées par la racine de composition.
  Raison : ce sont des règles du langage ubiquitaire que les deux apps doivent partager à l'identique
  (une version ou un délai qui diverge entre web et bridge est un bug), pas des réglages
  d'environnement ; le shared kernel reste sans dépendance ; l'injection ajouterait de la plomberie
  sans variation possible. Seule la valeur **effective** de la capacité
  (`OPEN_SPACE_MAX_CONCURRENT_AGENTS`) est injectée par la racine de composition, la constante servant
  de défaut. `contracts/protocol.ts` réexporte `PROTOCOL_VERSION` : un changement non rétrocompatible
  du protocole se fait toujours dans `contracts/`, et l'incrément de la constante dans
  `domain/connection.ts` fait partie du même `/protocol-change`.
- **Spécification de session** : `AgentSessionConfig` reste un DTO de `contracts/` ; le cœur du bridge
  manipule l'objet-valeur `SessionSpec` (`domain/sessions/session-spec.ts` : agent, prompt système,
  outils autorisés, politique d'approbation, modèle, dossier de travail, `maxTurns`), produit par
  `interface/ws/command-parser.ts` à partir de la commande `task.assign` validée.
- **Sens de dépendance** : `contracts/` importe `domain/`, jamais l'inverse (règle
  `layers/allowed-imports` sur `packages/shared/src/domain/**`, en plus de l'interdiction de toute
  dépendance non relative sur `packages/shared/**`).
- Le déplacement de `protocol.ts` ne change pas le protocole (`PROTOCOL_VERSION` inchangé) mais touche
  le fichier : il passe par `/protocol-change` et l'agent `architect` (règle d'or n° 4). Fait en
  tête de #25 (étape 1) : `models.ts` et `protocol.ts` supprimés, l'export `.` réexporte
  `domain` et `contracts` avec une surface identique.
- Fin de migration : `^@open-space/shared$` est interdit dans `domain` et `application` du bridge
  (fait avec #25, en plus du motif `contracts`). Restera à supprimer l'export `.` quand le web n'en
  dépendra plus (#26).

## Ports et adapters

Les ports sont des interfaces TypeScript dans `application/ports/` ; les adapters dans
`infrastructure/` (sortants) ou `interface` / `ui` (entrants). Signatures indicatives.

### Bridge — ports sortants

| Port                   | Signature indicative                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Adapter                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `AgentSessionLauncher` | `launch(request: { spec: SessionSpec; prompt: string; cwd: string }, callbacks: { guard(call: ToolCall): Promise<ToolDecision>; askPermission(ask: PermissionAsk, signal: AbortSignal): Promise<PermissionVerdict> }, signal: AbortSignal): AsyncIterable<SessionMessage>` — `SessionMessage` = `AgentText` \| `ToolUse` \| `ToolResults` \| `SessionCompleted` \| `SessionFailed` (domaine, pas `SDKMessage` ; une erreur du SDK devient un `SessionFailed` sans consommation) | `ToolUse` \| `ToolResult` \| `SessionCompleted` \| `SessionFailed` (domaine, pas `SDKMessage`) | `infrastructure/claude-sdk/` (`query`, options, hooks `PreToolUse`, `canUseTool`, `settingSources: []`, `permissionMode: "default"`) |
| `WorkspaceFileSystem`  | `realPath(path: string): string \| null` ; `resolveTarget(cwd: string, target: string): string \| null` (ancêtre existant, liens pendants refusés) ; `isDirectory(path: string): boolean` ; `ensureDirectory(path: string): void` — **synchrone** (vérification et réservation du slot atomiques)                                                                                                                                                                               | `infrastructure/fs/node-workspace-file-system.ts`                                              |
| `Clock`                | `now(): number`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `infrastructure/system/system-clock.ts`                                                        |
| `Scheduler`            | `schedule(delayMs: number, task: () => void): () => void` (renvoie l'annulation ; minuterie `unref` dans l'adapter, vérifié par test)                                                                                                                                                                                                                                                                                                                                           | `infrastructure/system/node-scheduler.ts`                                                      |
| `IdGenerator`          | `newRequestId(): string` (non devinable)                                                                                                                                                                                                                                                                                                                                                                                                                                        | `infrastructure/system/crypto-id-generator.ts`                                                 |
| `PairingSecrets`       | `generateToken(): string` ; `matches(expected: string, received: string): boolean` (temps constant)                                                                                                                                                                                                                                                                                                                                                                             | `infrastructure/system/crypto-pairing-secrets.ts`                                              |
| `DomainEventPublisher` | `publish(event: DomainEvent): void`                                                                                                                                                                                                                                                                                                                                                                                                                                             | `interface/ws/` (traduction en `BridgeEvent`, diffusion, journal)                              |
| `Logger`               | `info(line: string): void` ; `error(message: string, cause?: unknown): void`                                                                                                                                                                                                                                                                                                                                                                                                    | `infrastructure/system/console-logger.ts`                                                      |

La minuterie d'arrêt de `Shutdown` (délai maximal d'attente des boucles de lecture) passe par
`Scheduler` et est donc `unref` : elle ne retient pas le process. Sans effet en pratique, le serveur
WebSocket écoutant encore à ce moment-là.

### Bridge — adapters entrants (`interface/`)

- `interface/ws/bridge-server.ts` : `ws`, vérification `Origin` (403), `maxPayload` (1 Mo), minuterie de
  poignée de main, battement ; écoute **uniquement** sur `127.0.0.1` ; la poignée de main passe par
  le cas d'usage `AuthenticateConnection` (qui rejoue les demandes en attente pour la connexion) ;
  les règles du contexte Connexion `domain/connection/admission.ts` (au plus 8 connexions non
  authentifiées, refus 1013 ; messages avant appairage limités à 4 Ko, fermeture 1009) y sont appliquées.
  Une connexion refusée libère sa place aussitôt et est coupée après `REFUSAL_GRACE_MS` si le client
  n'accuse pas la fermeture (port `Scheduler`) ; le journal de saturation est limité à un message par minute
  (port `Clock`).
- `interface/ws/command-parser.ts` : message non fiable → commande applicative validée
  (`ParsedCommand`) ; `task.assign` → `SessionSpec` + prompt + `taskId`.
- `interface/ws/command-dispatcher.ts` : commande → cas d'usage (tronque la raison d'un refus de
  permission, répond à l'émetteur seul en cas d'erreur).
- `interface/ws/event-mapper.ts` : `DomainEvent` → `BridgeEvent` (troncature, neutralisation des
  caractères de contrôle, titre/détail des demandes).

### Web — ports sortants

| Port              | Signature indicative                                                                                                                                                                                                                              | Adapter                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BridgeTransport` | `open(url: string, handlers: { onOpen(): void; onActivity(): void; onSignal(s: ConnectionSignal): void; onClose(code: number): void }): TransportHandle` ; `TransportHandle = { send(command: BridgeCommand): void; close(code?: number): void }` | `infrastructure/browser-websocket-transport.ts` (`WebSocket`, `JSON`, `parseBridgeEvent`, `BridgeCommand` → `AppCommand`, `BridgeEvent` → `ConnectionSignal`) |
| `PairingStore`    | `load(): SavedPairing` (`{ token, port \| null }`) ; `save(pairing: Pairing): void` ; `forgetToken(): void`                                                                                                                                       | `infrastructure/browser-pairing-store.ts`                                                                                                                     |
| `Clock`           | `now(): number`                                                                                                                                                                                                                                   | `infrastructure/system-clock.ts`                                                                                                                              |
| `Scheduler`       | `schedule(delayMs: number, task: () => void): () => void`                                                                                                                                                                                         | `infrastructure/browser-scheduler.ts`                                                                                                                         |
| `Random`          | `next(): number` (dans `[0, 1[`, jitter)                                                                                                                                                                                                          | `infrastructure/math-random.ts`                                                                                                                               |
| `BridgeEndpoint`  | `defaultPort(): number` ; `urlFor(port: number): string` (`ws://127.0.0.1:<port>`)                                                                                                                                                                | `infrastructure/bridge-endpoint.ts` (`NEXT_PUBLIC_BRIDGE_PORT`)                                                                                               |

`PairingStore` (#21) : le token vit en `sessionStorage` (l'ancien token de `localStorage` est supprimé). Limite : `sessionStorage` est propre à chaque **onglet** (un nouvel onglet demande de recoller le token ; seule la duplication d'onglet le recopie), et la restauration de session du navigateur (Chrome « Continuer là où vous vous étiez arrêté », Firefox) peut le restaurer : le token n'est donc pas garanti d'être oublié à la fermeture, le port en `localStorage` ; l'app impose une CSP et des en-têtes de sécurité via `next.config.ts` (`apps/web/src/security/security-headers.ts`).

Le port parle **uniquement en termes du domaine** ; l'adapter traduit dans les deux sens vers les DTO
de `contracts/` (interdits en `application`) :

- `BridgeCommand` (domaine, `features/bridge-connection/domain/commands.ts`) : `Authenticate { token }`
  pour commencer, d'autres variantes (`AssignTask`…) arriveront avec leurs contextes. L'adapter
  construit l'`AppCommand` (`app.hello` avec `PROTOCOL_VERSION`, etc.).
- `ConnectionSignal` (domaine) : `Hello { protocolVersion, bridgeVersion }` \| `Rejected { reason,
protocolVersion }` \| `Heartbeat`.
- `onActivity` signale tout message valide (preuve de vie qui réarme le chien de garde), même s'il
  n'est pas un `ConnectionSignal` ; les codes de fermeture fatals (4001, 4002) sont dupliqués dans le
  domaine (`FATAL_CLOSE_CODES`, les contrats lui sont interdits) et un test d'infrastructure vérifie
  qu'ils restent égaux à `BRIDGE_CLOSE_CODES`.
- Les autres `BridgeEvent` ne traversent pas ce port : l'adapter les traduit et les route vers les
  ports des contextes qui les consomment (définis dans leurs issues), chacun avec ses propres types
  de domaine.

## Arborescence cible

### Bridge (`apps/bridge/src`, couches d'abord, contextes ensuite)

```
src/
  index.ts                      point d'entrée du CLI : config, bannière, signaux (nom conservé,
                                `bin`, `tsup` et `dev` inchangés)
  composition.ts                racine de composition : `composeBridge(config, { queryFn?, log?,
                                logger?, pairingSecrets? })` instancie adapters, cas d'usage et
                                serveur ; appelée par `index.ts` et par les tests de bout en bout
  domain/errors.ts              `errorMessage` (texte d'une erreur inconnue, toutes couches)
  domain/
    sessions/                   agent-session.ts, session-pool.ts, session-spec.ts, activity.ts,
                                tool-target.ts, session-message.ts, events.ts
    permissions/                tool-catalog.ts, tool-guard.ts (décision pure), approval-policy.ts,
                                permission-request.ts, events.ts
    events.ts                   DomainEvent (union des événements de domaine)
    workspace/                  path-segments.ts, workspace-root.ts, protected-paths.ts
    connection/                 handshake.ts
  application/
    ports/                      agent-session-launcher.ts, workspace-file-system.ts, clock.ts,
                                scheduler.ts, id-generator.ts, pairing-secrets.ts,
                                domain-event-publisher.ts, logger.ts
    assign-task.ts  interrupt-agent.ts  respond-to-permission.ts  request-permission.ts
    guard-tool-use.ts  shutdown.ts  authenticate-connection.ts  replay-pending-permissions.ts
    session-core.ts             câblage des cas d'usage autour de l'état partagé (pool, demandes
                                en attente, boucles) ; finish-session.ts, handle-session-message.ts,
                                pending-permission-desk.ts, session-runs.ts : briques internes
  infrastructure/
    claude-sdk/                 claude-agent-session-launcher.ts, sdk-message-mapper.ts,
                                pre-tool-use-hook.ts
    fs/                         node-workspace-file-system.ts
    system/                     system-clock.ts, node-scheduler.ts, crypto-id-generator.ts,
                                crypto-pairing-secrets.ts, console-logger.ts
    config/                     load-config.ts
  interface/
    ws/                         bridge-server.ts, command-parser.ts, command-dispatcher.ts,
                                event-mapper.ts, bridge-event-publisher.ts, permission-text.ts,
                                truncate.ts
    log/                        event-log.ts
  testing/                      doubles en mémoire des ports (hors seuil ; n'importe que domain et
                                application)
```

### Web (`apps/web/src`, Next.js 16 App Router, contextes d'abord)

`src/app` ne contient que le routage et la composition (fichiers spéciaux `layout.tsx`, `page.tsx`,
`loading.tsx`…). Le code applicatif vit hors de `app`, dans `src/features/<contexte>/` (stratégie
« fichiers du projet hors de `app` » de la doc Next 16, `project-structure.md`) :

```
src/
  app/                          routes uniquement ; importe des composants de features/*/ui
  features/
    bridge-connection/
      domain/                   pairing.ts (Pairing, isValidPort), backoff.ts (computeBackoff),
                                connection-state.ts (BridgeState, transitions, refus fatal),
                                commands.ts (BridgeCommand), signals.ts (ConnectionSignal)
      application/              ports.ts, bridge-connection.ts (ouverture, chien de garde,
                                reconnexion, hello, envoi), cas d'usage : connect-to-bridge.ts,
                                disconnect-from-bridge.ts, load-pairing.ts, forget-token.ts,
                                observe-bridge-connection.ts (requête : état courant, abonnement)
      infrastructure/           browser-websocket-transport.ts, protocol-mapper.ts (DTO ⇄ domaine),
                                parse-bridge-event.ts, browser-pairing-store.ts,
                                bridge-endpoint.ts, browser-scheduler.ts, system-clock.ts,
                                math-random.ts, browser-environment.ts (détection Safari)
      ui/                       bridge-status-panel.tsx, bridge-status-view.ts (libellés et règles
                                d'affichage pures), use-bridge-connection.ts (hook React, n'appelle
                                que les cas d'usage), compose-bridge-connection.ts (racine de
                                composition : instancie adapters, session et cas d'usage)
    office-scene/
      domain/                   office-layout.ts (Workstation, OfficeLayout, computeOfficeLayout,
                                clampWorkstationCount), room.ts (RoomDimensions), camera-bounds.ts
                                (CameraBounds, computeCameraBounds, panCorrection, fitZoom),
                                default-office.ts (DEFAULT_SEATS)
      ui/                       office-scene.tsx (Canvas R3F), office-scene-backdrop.tsx (chargement
                                dynamique sans SSR), office-scene-error-boundary.tsx (la page survit
                                à un échec WebGL), workstation-boxes.ts (pièces du mobilier),
                                box-instances.tsx (instancing), room.tsx
                      (pas de couche application : YAGNI, la jonction est `computeOfficeLayout(office)`
                      appelée par l'UI ; un port de lecture du bureau viendra avec #5)
    agent-sessions/ permissions/ organisation/   (à venir, même découpage)
  security/                     en-têtes HTTP (CSP…) consommés par next.config.ts, fonctions pures
  shared/ui/                    composants d'interface génériques (à venir)
  testing/                      doubles de ports (hors seuil) : FakeBridgeTransport, ManualScheduler (temps
                                virtuel), FakeClock, FixedRandom, InMemoryPairingStore, FakeBridgeEndpoint
```

Règles propres au web : `"use client"` uniquement dans `ui/` (et `app/` si nécessaire) ; `domain` et
`application` sont importables côté serveur comme côté client puisqu'ils n'utilisent ni React ni le
navigateur ; un hook React est un adapter `ui` qui appelle les cas d'usage, la composition (instanciation
des adapters) étant dans `compose-*.ts`. Les tests importent les doubles de `src/testing/` par chemin relatif
(pas d'alias `@/testing`) ; les doubles importent les ports via `@/features/...`.

## TDD

1. **Rouge** : écrire d'abord un test qui échoue pour le comportement voulu (dans `domain` ou
   `application`), le lancer et constater l'échec pour la bonne raison.
2. **Vert** : le minimum de code pour le faire passer.
3. **Refactor** : nettoyer code et test, tests toujours verts.

| Niveau       | Quoi                                | Comment                                                                                                                                                                      | Part         |
| ------------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Domaine      | entités, objets-valeur, politiques  | fonctions pures, entrées → sorties ; aucun double, aucune fausse minuterie (l'horloge est un paramètre)                                                                      | la majorité  |
| Application  | cas d'usage                         | doubles de ports écrits à la main (`src/testing/`) : `FakeClock`, `ManualScheduler`, `FakeAgentSessionLauncher`, `InMemoryWorkspaceFileSystem`… ; pas de `vi.mock` de module | beaucoup     |
| Adapters     | `infrastructure`, `interface`, `ui` | contre la vraie technologie isolée : dossier temporaire (`fs`), `ws` sur le port 0, `query` simulée (SDK), `localStorage` factice                                            | quelques-uns |
| Bout en bout | bridge complet via WebSocket        | `interface/ws/bridge-server*.test.ts` (assemblage : `interface/ws/testing/test-bridge-server.ts`, un appel à `composeBridge`) : filet de sécurité de la migration            | très peu     |

- Tests colocalisés (`x.ts` → `x.test.ts`), noms en français (`it("refuse une deuxième tâche pour le
même agent")`).
- Un bug corrigé commence par un test qui le reproduit.
- Seuil : 90 % sur `domain` et `application`, vérifié par `pnpm test`. Les adapters n'ont pas de seuil
  mais restent testés.
- Boucle rouge → vert : `pnpm --filter open-space-bridge test:unit` / `pnpm --filter @open-space/web
test:unit` (`vitest run`, sans couverture ni seuil, éventuellement suivi d'un chemin de fichier) ;
  `test` (`vitest run --coverage`, avec seuil) reste la vérification finale, identique à la CI.

## Cartographie fichier actuel → couche cible

### Bridge (#25)

| Fichier actuel                                                                                                                                     | Contenu                                                       | Cible                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent-runner.ts` — `Session`, règles d'`assign` (ordre des refus, capacité, agents en arrêt), `finish` idempotent                                 | état et invariants des sessions                               | `domain/sessions/agent-session.ts`, `session-pool.ts`                                                                                                                                                                                                                                              |
| `agent-runner.ts` — `describeToolUse`, `READ_TOOLS`, `EDIT_TOOLS`, `toolTarget`                                                                    | activité d'un appel d'outil                                   | `domain/sessions/activity.ts` (`toolTarget` → `domain/sessions/tool-target.ts`)                                                                                                                                                                                                                    |
| `agent-runner.ts` — `permissionTitle`                                                                                                              | titre d'une demande (tronqué)                                 | `interface/ws/permission-text.ts` (présentation de transport)                                                                                                                                                                                                                                      |
| `agent-runner.ts` — `errorMessage`                                                                                                                 | texte d'une erreur inconnue                                   | `domain/errors.ts` (partagée par toutes les couches ; une erreur du SDK devient un `SessionFailed`)                                                                                                                                                                                                |
| `agent-runner.ts` — `PendingPermission.settle`, messages `DENY_*`                                                                                  | cycle de vie d'une demande                                    | `domain/permissions/permission-request.ts`                                                                                                                                                                                                                                                         |
| `agent-runner.ts` — `assign`, `interrupt`, `respond`, `shutdown`, `buildCanUseTool`, `pendingPermission*`                                          | orchestration                                                 | `application/assign-task.ts`, `interrupt-agent.ts`, `respond-to-permission.ts`, `shutdown.ts`, `request-permission.ts`, `replay-pending-permissions.ts` (`randomUUID` → `IdGenerator`, `Date.now`/`setTimeout` → `Clock`/`Scheduler`, `console.error` → `Logger`, `emit` → `DomainEventPublisher`) |
| `agent-runner.ts` — `query`, `buildOptions`, `handleMessage`, `flattenToolResultContent`, `QueryFn`                                                | SDK Claude                                                    | `infrastructure/claude-sdk/claude-agent-session-launcher.ts`, `sdk-message-mapper.ts`                                                                                                                                                                                                              |
| `agent-runner.ts` — construction des `BridgeEvent` (troncature, `truncated`)                                                                       | transport                                                     | `interface/ws/event-mapper.ts`                                                                                                                                                                                                                                                                     |
| `tool-guard.ts` — `decideToolUse` (ordre), `INTERACTIVE_TOOLS`, `FILE_TOOL_PATH_FIELDS`, `WRITE_TOOLS`, `AUTO_EXECUTED_PATHS`, `autoApprovedTools` | décision pure                                                 | `domain/permissions/tool-guard.ts`, `tool-catalog.ts`, `approval-policy.ts` ; `domain/workspace/protected-paths.ts`                                                                                                                                                                                |
| `tool-guard.ts` — `checkConfinement`, `relativeSegments`, `writesAutoExecutedFile` (motifs Glob, `node:path`)                                      | confinement avec résolution de chemins                        | `application/guard-tool-use.ts` (via `WorkspaceFileSystem`, `node:path` autorisé)                                                                                                                                                                                                                  |
| `tool-guard.ts` — `buildToolGuardHook`                                                                                                             | format du hook SDK                                            | `infrastructure/claude-sdk/`                                                                                                                                                                                                                                                                       |
| `workspace.ts` — `isInside`                                                                                                                        | appartenance d'un chemin                                      | `domain/workspace/path-segments.ts` (sur segments, sans `node:path`)                                                                                                                                                                                                                               |
| `workspace.ts` — `resolveTargetRealPath`, `isPathInsideWorkspace`, `realpathSync`/`lstatSync`/`statSync`                                           | accès disque                                                  | `infrastructure/fs/node-workspace-file-system.ts`                                                                                                                                                                                                                                                  |
| `workspace.ts` — `resolveWorkingDirectory`                                                                                                         | règle (dans la racine, dossier existant, message sans chemin) | `application/resolve-working-directory.ts` (via le port `WorkspaceFileSystem`) ; `ToolCall` est défini avec le port `AgentSessionLauncher`                                                                                                                                                         |
| `config.ts` — `assertWorkspaceRootAllowed`                                                                                                         | invariants de la racine                                       | `domain/workspace/workspace-root.ts`                                                                                                                                                                                                                                                               |
| `config.ts` — `loadConfig`, `normalizeOrigin`, `BridgeConfig`, `DEFAULT_WORKSPACE_DIRNAME` ; `resolveWorkspaceRoot`                                | environnement ; `mkdir` + `realpath`                          | `infrastructure/config/load-config.ts` ; `application/resolve-workspace-root.ts` (création + `realpath` via le port `WorkspaceFileSystem`)                                                                                                                                                         |
| `server.ts` — `WebSocketServer`, `verifyClient`, heartbeat, `rawToString`, `broadcast`                                                             | transport entrant                                             | `interface/ws/bridge-server.ts`                                                                                                                                                                                                                                                                    |
| `server.ts` — ordre des refus d'appairage                                                                                                          | règle de poignée de main                                      | `domain/connection/handshake.ts` + `application/authenticate-connection.ts`                                                                                                                                                                                                                        |
| `server.ts` — `generateToken`, `tokensMatch`                                                                                                       | crypto                                                        | `infrastructure/system/crypto-pairing-secrets.ts`                                                                                                                                                                                                                                                  |
| `server.ts` — `BRIDGE_VERSION`                                                                                                                     | version annoncée dans `bridge.hello`                          | `interface/ws/bridge-server.ts` (lue par `index.ts` pour la bannière)                                                                                                                                                                                                                              |
| `server.ts` — aiguillage des commandes                                                                                                             | dispatch                                                      | `interface/ws/command-dispatcher.ts`                                                                                                                                                                                                                                                               |
| `validation.ts`                                                                                                                                    | validation des DTO entrants                                   | `interface/ws/command-parser.ts`                                                                                                                                                                                                                                                                   |
| `permission-text.ts`                                                                                                                               | présentation des demandes (titre, détail, neutralisation)     | `interface/ws/permission-text.ts`                                                                                                                                                                                                                                                                  |
| `truncate.ts`                                                                                                                                      | limites de transport                                          | `interface/ws/truncate.ts`                                                                                                                                                                                                                                                                         |
| `event-log.ts` — `formatEventLog` ; `summarizeToolInput`                                                                                           | journal ; cible d'un outil                                    | `interface/log/event-log.ts` ; `domain/sessions/tool-target.ts`                                                                                                                                                                                                                                    |
| `index.ts`                                                                                                                                         | démarrage, signaux                                            | `index.ts` (entrée) et `composition.ts` (racine de composition, `composeBridge`)                                                                                                                                                                                                                   |
| `*.test.ts`                                                                                                                                        | tests                                                         | suivent leur sujet ; `agent-runner.*.test.ts` éclatés en tests de domaine, de cas d'usage (doubles) et d'adapter SDK ; `server.*.test.ts` déplacés en `interface/ws/bridge-server*.test.ts` (assertions inchangées)                                                                                |

**Ordre conseillé (#25)**, chaque étape livrable, tests existants verts **sans modification** :

1. Découper `packages/shared` en `domain/` et `contracts/` (export `.` conservé) — via
   `/protocol-change`, `PROTOCOL_VERSION` inchangé.
2. Extraire les feuilles pures vers `domain/` (`isInside` sur segments, catalogue et décision
   d'outil, `autoApprovedTools`, `describeToolUse`, `summarizeToolInput`, invariants de la racine,
   poignée de main) en TDD ; les anciens fichiers réexportent (façades).
3. Introduire les ports et leurs adapters (`fs`, horloge, minuteries, identifiants, secrets, journal),
   injectés dans `AgentRunner` avec des valeurs par défaut.
4. Extraire l'adapter SDK (`AgentSessionLauncher`) : `AgentRunner` ne voit plus `SDKMessage`.
5. Éclater `AgentRunner` en cas d'usage émettant des événements de domaine ; `event-mapper` produit
   les `BridgeEvent`.
6. Déplacer `server`, `validation`, `event-log`, `permission-text`, `truncate` vers `interface/` ;
   `composition.ts` devient la racine de composition (`composeBridge`), `index.ts` reste le point d'entrée.
7. Supprimer les façades, puis interdire `^@open-space/shared$` dans `domain` / `application`.

Avancement (#25) : **terminé** (étapes 1 à 7). Les façades `agent-runner.ts`, `tool-guard.ts` et
`workspace.ts` sont supprimées ; à la racine de `apps/bridge/src` il ne reste que `index.ts`, `composition.ts` (racine de
composition) et `testing/`. Arborescence réelle conforme à la cible ci-dessus, avec en plus
`interface/ws/bridge-server.{,tasks.,permissions.}test.ts` (bout en bout) et `interface/ws/testing/test-bridge-server.ts`
(assemblage de test : un appel à `composeBridge` avec un SDK simulable). Les tests de `agent-runner.*`,
`tool-guard` et `workspace` ont été répartis entre domaine, cas d'usage, adapter SDK, `event-mapper`,
`permission-text`, `truncate` et serveur ; `^@open-space/shared$` est interdit dans `domain` et
`application`.

**Consignes à mettre à jour** quand `protocol.ts` devient `contracts/protocol.ts` (étape 1) :

- `CLAUDE.md`, règle d'or n° 4 (chemin `packages/shared/src/contracts/protocol.ts`, et
  `domain/connection.ts` pour `PROTOCOL_VERSION`) ;
- `.claude/skills/protocol-change/SKILL.md` (chemins, emplacement de `PROTOCOL_VERSION`) ;
- `.claude/agents/bridge-engineer.md` (chemins du protocole et des types partagés) ;
- `.claude/agents/qa-tester.md` (script `test` d'un nouveau package, ex. `packages/shared` s'il
  reçoit des fonctions de domaine) ;
- le prompt de l'agent `architect` (périmètre `models.ts` / `protocol.ts`) ;
- `.claude/agents/data-engineer.md` et `.claude/agents/product-planner.md` (anciens chemins
  `models.ts` / `protocol.ts`), ainsi que la ligne « `packages/shared` = … » de `CLAUDE.md`.

### Web (#26)

| Fichier actuel                                                                                                                              | Contenu                                          | Cible                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/layout.tsx`, `app/page.tsx`                                                                                                            | routage, métadonnées, composition                | restent dans `src/app` ; `page.tsx` importe `@/features/bridge-connection/ui/bridge-status-panel`                                                          |
| `components/bridge-status.tsx` — composant, `LABELS`, `DOT`, `rejectionMessage`, `formatTime`                                               | présentation                                     | `features/bridge-connection/ui/bridge-status-panel.tsx`                                                                                                    |
| `components/bridge-status.tsx` — `isSafari`, `window.location`                                                                              | API du navigateur                                | `features/bridge-connection/infrastructure/browser-environment.ts`                                                                                         |
| `components/bridge-status.tsx` — validation du port                                                                                         | règle                                            | `features/bridge-connection/domain/pairing.ts` (`isValidPort`)                                                                                             |
| `lib/bridge/client.ts` — `BridgeStatus`, `BridgeState`, `INITIAL_BRIDGE_STATE`, transitions (`hello`, `rejected`, refus fatal, `heartbeat`) | machine à états                                  | `features/bridge-connection/domain/connection-state.ts`                                                                                                    |
| `lib/bridge/client.ts` — `computeBackoff`                                                                                                   | politique de reconnexion                         | `features/bridge-connection/domain/backoff.ts` (aléa en paramètre)                                                                                         |
| `lib/bridge/client.ts` — `createBridgeClient` (ouverture, chien de garde, reconnexion, `app.hello`, `send`)                                 | orchestration                                    | `features/bridge-connection/application/bridge-connection.ts` (ports `BridgeTransport`, `Scheduler`, `Clock`, `Random`)                                    |
| `lib/bridge/client.ts` — `WebSocketLike`, `globalThis.WebSocket`, `parseBridgeEvent`, `JSON`                                                | transport                                        | `features/bridge-connection/infrastructure/browser-websocket-transport.ts`                                                                                 |
| `lib/bridge/storage.ts` — `isValidPort`, `StoredPairing`                                                                                    | règle, objet-valeur                              | `features/bridge-connection/domain/pairing.ts`                                                                                                             |
| `lib/bridge/storage.ts` — `loadPairing`, `savePairing`, `clearPairing`                                                                      | `localStorage` (port) / `sessionStorage` (token) | `features/bridge-connection/infrastructure/browser-pairing-store.ts`                                                                                       |
| `lib/bridge/storage.ts` — `defaultPort`, `bridgeUrl`                                                                                        | environnement, URL                               | `features/bridge-connection/infrastructure/bridge-endpoint.ts`                                                                                             |
| `lib/bridge/use-bridge-connection.ts`                                                                                                       | hook React (état, composition)                   | `features/bridge-connection/ui/use-bridge-connection.ts`                                                                                                   |
| `lib/bridge/client.test.ts`                                                                                                                 | tests                                            | éclaté : domaine (backoff, transitions), application (`FakeWebSocket` devient un `FakeTransport` + `ManualScheduler`), infrastructure (`parseBridgeEvent`) |

**Ordre conseillé (#26)** : (1) extraire `domain/` (`pairing`, `backoff`, `connection-state`) en TDD,
`client.ts` les importe ; (2) créer les ports et `application/bridge-connection.ts`, `client.ts`
devient l'adapter `browser-websocket-transport` ; (3) adapters `localStorage` et endpoint ; (4)
déplacer composant et hook dans `ui/`, mettre à jour `page.tsx`, supprimer `lib/` et `components/`.
Le comportement visible (statuts, messages, reconnexion) reste identique à chaque étape.

Avancement (#26) : **terminé** (étapes 1 à 4). `lib/` et `components/` sont supprimés ; `src/app` ne
garde que le routage. Écarts avec la cible ci-dessus : `application/` contient en plus les cas d'usage
`connect-to-bridge.ts`, `disconnect-from-bridge.ts`, `forget-token.ts`, `load-pairing.ts` (la session
est la classe `BridgeConnection`) ; `infrastructure/` découpe `parse-bridge-event.ts` et
`protocol-mapper.ts` (traduction DTO ⇄ domaine) ; `ui/` ajoute `bridge-status-view.ts` (libellés et
messages purs, testés) et `compose-bridge-connection.ts` (racine de composition de la fonctionnalité).

## Conséquences

- Plus de fichiers et quelques traductions (DTO ⇄ domaine) ; en échange, chaque règle métier se
  teste en millisecondes, sans SDK ni réseau, et les frontières sont vérifiées en CI.
- Un agent qui ajoute du code doit d'abord choisir sa couche ; le lint le corrige s'il se trompe.
- Les modifications du protocole restent soumises à `/protocol-change` ; elles ne touchent plus que
  `contracts/` et les mappers des deux apps.
