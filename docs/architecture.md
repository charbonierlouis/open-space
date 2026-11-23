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

| Couche                | Peut importer                                                   | Interdit (lint)                                                                                                                                                                                                                                                                                             |
| --------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`              | ses fichiers, `@open-space/shared`, `vitest` (tests)            | toute autre bibliothèque ; SDK, `ws`, **tout** module Node (y compris `node:path`, `node:crypto`), React, Next ; `application` / `infrastructure` / `interface` / `ui` ; globals à effet de bord (`process`, timers, `console`, `fetch`, `Date.now`, `Math.random`, `window`, `localStorage`, `WebSocket`…) |
| `application`         | `domain`, ses ports, `@open-space/shared`, `node:path` (bridge) | SDK, `ws`, modules Node d'I/O (`fs`, `net`, `http*`, `tls`, `child_process`, `os`…), React, Next ; `infrastructure` / `interface` / `ui` ; `process`, `fetch`, API navigateur                                                                                                                               |
| `infrastructure`      | tout ce qui précède + bibliothèques techniques                  | (convention) `interface` / `ui`                                                                                                                                                                                                                                                                             |
| `interface` / `ui`    | tout ce qui précède                                             | —                                                                                                                                                                                                                                                                                                           |
| racine de composition | tout (`apps/bridge/src/main.ts`, hooks React de composition)    | —                                                                                                                                                                                                                                                                                                           |

Dans les deux couches internes, `@open-space/shared/contracts` est aussi interdit (DTO de transport,
voir plus bas).

### Garde-fous automatiques

- **Lint** (`pnpm lint`, en CI) : `no-restricted-imports` (motifs `regex` sur le spécificateur, donc
  valables pour `../infrastructure/x` comme pour `@/features/x/infrastructure/y`),
  `no-restricted-globals` et `no-restricted-properties`, par `files` :
  - bridge et shared : `eslint.config.mjs` (racine) — `apps/bridge/src/domain/**`,
    `apps/bridge/src/application/**`, `packages/shared/**` (aucun import non relatif) ;
  - web : `apps/web/eslint.config.mjs` — `src/**/domain/**`, `src/**/application/**`.
  - Limite connue : un `import()` dynamique n'est pas vérifié ; il est interdit par convention dans
    ces couches.
- **Couverture** (`pnpm test` = `vitest run --coverage`) : seuil 90 % (lignes, branches, fonctions,
  instructions) sur `apps/bridge/src/{domain,application}/**` et
  `apps/web/src/**/{domain,application}/**`. Tous les fichiers de ces dossiers comptent, même ceux
  qu'aucun test n'importe. Tant que ces dossiers sont vides, le seuil passe (0/0).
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

Les contextes communiquent par des **événements de domaine** à l'intérieur d'une app, et par le
**protocole** (contrats) entre apps.

### Langage ubiquitaire

| Terme (FR)                       | Identifiant                                           | Contexte          | Définition                                                                                                                |
| -------------------------------- | ----------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Bureau                           | `Office`                                              | Organisation      | Groupe d'agents partageant un dossier de travail et un nombre de places                                                   |
| Agent                            | `Agent`                                               | Organisation      | Employé virtuel : rôle, prompt système, outils, politique d'approbation, modèle                                           |
| Tâche                            | `Task`, `taskId`                                      | Sessions          | Travail confié à un agent par un prompt                                                                                   |
| Configuration de session         | `AgentSessionConfig`                                  | Sessions          | Ce que le bridge sait d'un agent (il est sans état) : envoyé avec chaque affectation                                      |
| Session d'agent                  | `AgentSession` (aujourd'hui `Session`)                | Sessions          | Exécution d'une tâche par un agent via le SDK ; au plus une par agent                                                     |
| Affecter / refus d'affectation   | `assign`, `TaskRejectionReason`                       | Sessions          | Démarrer une session ; refus typé (`agent_busy`, `task_already_running`, `capacity_reached`, `invalid_working_directory`) |
| Capacité                         | `maxConcurrentAgents`                                 | Sessions          | Nombre maximal de sessions simultanées (sessions interrompues pas encore arrêtées comprises)                              |
| Interrompre                      | `interrupt`                                           | Sessions          | Arrêter la tâche en cours (`task.failed` / `interrupted`)                                                                 |
| Échec                            | `TaskFailureReason`                                   | Sessions          | `interrupted`, `max_turns`, `execution_error`                                                                             |
| Activité                         | `AgentActivity`                                       | Sessions          | Ce que fait l'agent (`thinking`, `reading`, `editing`, `waiting_permission`…), pilote l'animation                         |
| Consommation                     | `TaskUsage`                                           | Sessions          | Tokens, coût, durée, nombre de tours                                                                                      |
| Outil / appel d'outil            | `tool`, `ToolUse`, `toolUseId`                        | Permissions       | Action demandée par l'agent (Read, Bash…), identifiée par le SDK                                                          |
| Outils autorisés                 | `allowedTools`                                        | Permissions       | Outils exécutés sans demande                                                                                              |
| Politique d'approbation          | `ToolApprovalPolicy` (`ask_always`, `auto_read_only`) | Permissions       | Sort des outils hors `allowedTools`                                                                                       |
| Outils en lecture seule          | `READ_ONLY_TOOLS`                                     | Permissions       | Read, Glob, Grep, LS                                                                                                      |
| Outils auto-approuvés            | `autoApprovedTools`                                   | Permissions       | `allowedTools` + lecture seule si `auto_read_only`                                                                        |
| Décision d'outil                 | `ToolDecision` (`deny` / `ask` / `none`)              | Permissions       | Résultat de la garde (aujourd'hui `decideToolUse`)                                                                        |
| Demande de permission            | `PermissionRequest`, `requestId`                      | Permissions       | Question posée à l'utilisateur ; expire après `PERMISSION_TIMEOUT_MS`                                                     |
| Issue d'une demande              | `PermissionOutcome`                                   | Permissions       | `allowed`, `denied`, `timeout`, `cancelled` ; la première l'emporte                                                       |
| Racine des espaces de travail    | `workspaceRoot`                                       | Espace de travail | Dossier sous lequel tout dossier de travail doit se trouver ; jamais `/`, le dossier personnel ou un ancêtre              |
| Dossier de travail               | `workingDirectory`, `cwd`                             | Espace de travail | Dossier d'une tâche, réel (liens suivis), dans la racine                                                                  |
| Confinement                      | `checkConfinement`, `isInside`                        | Espace de travail | Refus définitif d'un outil fichier visant un chemin hors du dossier de travail                                            |
| Fichiers auto-exécutés           | `AUTO_EXECUTED_PATHS`                                 | Espace de travail | `.envrc`, `.vscode`… : écriture toujours soumise à l'utilisateur                                                          |
| Appairage / token d'appairage    | `pairing`, `token`                                    | Connexion         | Secret affiché par le bridge, saisi dans l'app                                                                            |
| Poignée de main                  | `app.hello` / `bridge.hello`                          | Connexion         | Authentification de la connexion dans `HANDSHAKE_TIMEOUT_MS`                                                              |
| Refus d'appairage                | `RejectionReason`                                     | Connexion         | `invalid_token`, `protocol_mismatch`, `handshake_timeout`, `invalid_message`                                              |
| Origine autorisée                | `allowedOrigins`                                      | Connexion         | `Origin` HTTP acceptée à l'upgrade (comparaison exacte)                                                                   |
| Battement                        | `heartbeat`                                           | Connexion         | Preuve de vie ; au-delà de `HEARTBEAT_TIMEOUT_MS` sans message, connexion morte                                           |
| Reconnexion                      | `computeBackoff`, `attempt`                           | Connexion         | Backoff exponentiel plafonné avec jitter ; jamais après un refus fatal                                                    |
| Événement / commande (transport) | `BridgeEvent`, `AppCommand`                           | contrats          | DTO JSON du protocole, discriminés par `type`                                                                             |
| Événement de domaine             | `DomainEvent` (`TaskStarted`…)                        | tous              | Fait métier interne, sans contrainte de transport (pas de troncature)                                                     |

### Éléments DDD identifiés dans le code actuel

| Contexte          | Agrégats / entités                                                                                                                                                                | Objets-valeur                                                                                    | Politiques (services de domaine)                                                                                                          | Événements de domaine                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Sessions          | `SessionPool` (racine : sessions actives + agents en arrêt, `AgentRunner.sessions` / `stoppingAgents`) ; `AgentSession` (`Session` : `finished` garantit un seul événement final) | `AgentSessionConfig`, `TaskUsage`, `AgentActivity`, `TaskRejectionReason`, `TaskFailureReason`   | ordre des refus d'`assign` ; activité d'un appel d'outil (`describeToolUse`) ; activité après résolution d'une demande                    | `TaskStarted`, `TaskRejected`, `TaskCompleted`, `TaskFailed`, `AgentActivityChanged`, `AgentSpoke`, `ToolUsed`, `ToolResultReceived` |
| Permissions       | `PermissionRequest` (règle « la première issue l'emporte », `settle`), rattachée à une `AgentSession`                                                                             | `ToolApprovalPolicy`, `ToolCall`, `ToolDecision`, `PermissionOutcome`                            | garde d'outil (`decideToolUse` : confinement → fichier auto-exécuté → outil interactif → auto-approuvé → demande) ; `autoApprovedTools`   | `PermissionRequested`, `PermissionResolved`                                                                                          |
| Espace de travail | —                                                                                                                                                                                 | `WorkspaceRoot` (invariants de `assertWorkspaceRootAllowed`), `WorkingDirectory`, `PathSegments` | appartenance d'un chemin (`isInside`), interdits `.git` et `AUTO_EXECUTED_PATHS`, catalogue des outils fichiers (`FILE_TOOL_PATH_FIELDS`) | —                                                                                                                                    |
| Connexion         | bridge : `Handshake` (ordre `invalid_message` → `protocol_mismatch` → `invalid_token`) ; web : `BridgeConnection` (`BridgeState`)                                                 | `PairingToken`, `ProtocolVersion`, `Pairing` (token + port), `RejectionReason`                   | refus fatal ou non (`invalid_token`, `protocol_mismatch`) ; backoff                                                                       | web : `ConnectionEstablished`, `PairingRejected`, `ConnectionLost`                                                                   |

## Shared kernel et contrats de transport

`packages/shared` reste **un seul package** (pas de nouveau package, toujours zéro dépendance), découpé
en deux sous-chemins exportés :

```
packages/shared/src/
  domain/          → @open-space/shared/domain     (shared kernel)
    ids.ts           Id
    sessions.ts      AgentActivity, TaskUsage, TaskRejectionReason, TaskFailureReason
    permissions.ts   ToolApprovalPolicy, READ_ONLY_TOOLS, PermissionOutcome, PERMISSION_TIMEOUT_MS
    organisation.ts  Office, Agent, Task, TaskStatus
    connection.ts    RejectionReason
    index.ts
  contracts/       → @open-space/shared/contracts  (DTO du protocole WebSocket)
    protocol.ts      PROTOCOL_VERSION, BridgeEvent, AppCommand, AgentSessionConfig,
                     BRIDGE_CLOSE_CODES, APP_COMMAND_TYPES, BRIDGE_EVENT_TYPES,
                     DEFAULT_BRIDGE_PORT, DEFAULT_ALLOWED_ORIGINS, HANDSHAKE_TIMEOUT_MS,
                     HEARTBEAT_*, MAX_EVENT_TEXT_LENGTH, MAX_PERMISSION_*_LENGTH,
                     DEFAULT_MAX_CONCURRENT_AGENTS
    index.ts
  index.ts         réexporte les deux (compatibilité pendant la migration, supprimé à la fin)
```

- **Domaine partagé** : concepts que les deux apps doivent nommer pareil (raisons de refus, issues,
  activités). Les DTO s'y réfèrent.
- **Contrats** : forme des messages, limites de transport (`MAX_EVENT_TEXT_LENGTH`, troncature,
  champs `truncated`), constantes de connexion. Ils ne sont utilisés qu'aux frontières : `interface`
  et `infrastructure`. Un événement de domaine garde par exemple l'entrée **intégrale** d'un outil ;
  c'est l'adapter qui tronque pour le transport.
- Le déplacement de `protocol.ts` ne change pas le protocole (`PROTOCOL_VERSION` inchangé) mais touche
  le fichier : il passe par `/protocol-change` et l'agent `architect` (règle d'or n° 4). À faire en
  tête de #25.
- Fin de migration : supprimer l'export `.` et interdire `^@open-space/shared$` dans `domain` et
  `application` (le motif `contracts` est déjà actif).

## Ports et adapters

Les ports sont des interfaces TypeScript dans `application/ports/` ; les adapters dans
`infrastructure/` (sortants) ou `interface` / `ui` (entrants). Signatures indicatives.

### Bridge — ports sortants

| Port                   | Signature indicative                                                                                                                                                                                                                                                                                                                      | Adapter                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `AgentSessionLauncher` | `launch(spec: SessionSpec, callbacks: { guard(call: ToolCall): Promise<ToolDecision>; askPermission(call: ToolCall, signal: AbortSignal): Promise<PermissionVerdict> }, signal: AbortSignal): AsyncIterable<SessionMessage>` — `SessionMessage` = `AgentText` \| `ToolUse` \| `ToolResult` \| `SessionResult` (domaine, pas `SDKMessage`) | `infrastructure/claude-sdk/` (`query`, options, hooks `PreToolUse`, `canUseTool`, `settingSources: []`, `permissionMode: "default"`) |
| `WorkspaceFileSystem`  | `realPath(path: string): string \| null` ; `resolveTarget(cwd: string, target: string): string \| null` (ancêtre existant, liens pendants refusés) ; `isDirectory(path: string): boolean` ; `ensureDirectory(path: string): void` — **synchrone** (vérification et réservation du slot atomiques)                                         | `infrastructure/fs/node-workspace-file-system.ts`                                                                                    |
| `Clock`                | `now(): number`                                                                                                                                                                                                                                                                                                                           | `infrastructure/system/system-clock.ts`                                                                                              |
| `Scheduler`            | `schedule(delayMs: number, task: () => void): () => void` (renvoie l'annulation ; `unref` dans l'adapter)                                                                                                                                                                                                                                 | `infrastructure/system/node-scheduler.ts`                                                                                            |
| `IdGenerator`          | `newRequestId(): string` (non devinable)                                                                                                                                                                                                                                                                                                  | `infrastructure/system/crypto-id-generator.ts`                                                                                       |
| `PairingSecrets`       | `generateToken(): string` ; `matches(expected: string, received: string): boolean` (temps constant)                                                                                                                                                                                                                                       | `infrastructure/system/crypto-pairing-secrets.ts`                                                                                    |
| `DomainEventPublisher` | `publish(event: DomainEvent): void`                                                                                                                                                                                                                                                                                                       | `interface/ws/` (traduction en `BridgeEvent`, diffusion, journal)                                                                    |
| `Logger`               | `info(line: string): void` ; `error(message: string): void`                                                                                                                                                                                                                                                                               | `infrastructure/system/console-logger.ts`                                                                                            |

### Bridge — adapters entrants (`interface/`)

- `interface/ws/bridge-server.ts` : `ws`, vérification `Origin` (403), `maxPayload`, minuterie de
  poignée de main, battement ; écoute **uniquement** sur `127.0.0.1`.
- `interface/ws/command-parser.ts` : `AppCommand` non fiable → commande validée (aujourd'hui
  `validation.ts`).
- `interface/ws/command-dispatcher.ts` : commande → cas d'usage.
- `interface/ws/event-mapper.ts` : `DomainEvent` → `BridgeEvent` (troncature, neutralisation des
  caractères de contrôle, titre/détail des demandes).

### Web — ports sortants

| Port              | Signature indicative                                                                                                                                                                                                                                  | Adapter                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `BridgeTransport` | `open(url: string, handlers: { onOpen(): void; onSignal(s: ConnectionSignal): void; onEvent(e: unknown): void; onClose(code: number): void }): TransportHandle` ; `TransportHandle = { send(command: AppCommand): void; close(code?: number): void }` | `infrastructure/browser-websocket-transport.ts` (`WebSocket`, `JSON`, `parseBridgeEvent`) |
| `PairingStore`    | `load(): Pairing \| null` ; `save(pairing: Pairing): void` ; `forgetToken(): void`                                                                                                                                                                    | `infrastructure/local-storage-pairing-store.ts`                                           |
| `Clock`           | `now(): number`                                                                                                                                                                                                                                       | `infrastructure/system-clock.ts`                                                          |
| `Scheduler`       | `schedule(delayMs: number, task: () => void): () => void`                                                                                                                                                                                             | `infrastructure/browser-scheduler.ts`                                                     |
| `Random`          | `next(): number` (dans `[0, 1[`, jitter)                                                                                                                                                                                                              | `infrastructure/math-random.ts`                                                           |
| `BridgeEndpoint`  | `defaultPort(): number` ; `urlFor(port: number): string` (`ws://127.0.0.1:<port>`)                                                                                                                                                                    | `infrastructure/bridge-endpoint.ts` (`NEXT_PUBLIC_BRIDGE_PORT`)                           |

`ConnectionSignal` (domaine) : `Hello { protocolVersion, bridgeVersion }` \| `Rejected { reason,
protocolVersion }` \| `Heartbeat`. Les autres `BridgeEvent` sont transmis aux contextes qui les
consomment, chacun traduisant son sous-ensemble.

## Arborescence cible

### Bridge (`apps/bridge/src`, couches d'abord, contextes ensuite)

```
src/
  main.ts                       racine de composition (lit la config, instancie adapters et cas d'usage)
  domain/
    sessions/                   agent-session.ts, session-pool.ts, activity.ts, tool-target.ts, events.ts
    permissions/                tool-catalog.ts, tool-guard.ts (décision pure), approval-policy.ts,
                                permission-request.ts, events.ts
    workspace/                  path-segments.ts, workspace-root.ts, protected-paths.ts
    connection/                 handshake.ts
  application/
    ports/                      agent-session-launcher.ts, workspace-file-system.ts, clock.ts,
                                scheduler.ts, id-generator.ts, pairing-secrets.ts,
                                domain-event-publisher.ts, logger.ts
    assign-task.ts  interrupt-agent.ts  respond-to-permission.ts  request-permission.ts
    guard-tool-use.ts  shutdown.ts  authenticate-connection.ts  replay-pending-permissions.ts
  infrastructure/
    claude-sdk/                 claude-agent-session-launcher.ts, sdk-message-mapper.ts
    fs/                         node-workspace-file-system.ts
    system/                     system-clock.ts, node-scheduler.ts, crypto-id-generator.ts,
                                crypto-pairing-secrets.ts, console-logger.ts
    config/                     load-config.ts
  interface/
    ws/                         bridge-server.ts, command-parser.ts, command-dispatcher.ts,
                                event-mapper.ts, permission-text.ts, truncate.ts
    log/                        event-log.ts
  testing/                      doubles de ports partagés par les tests (hors seuil de couverture)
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
                                connection-state.ts (BridgeState, transitions, refus fatal)
      application/              ports.ts, bridge-connection.ts (ouverture, chien de garde,
                                reconnexion, hello, envoi)
      infrastructure/           browser-websocket-transport.ts, local-storage-pairing-store.ts,
                                bridge-endpoint.ts, browser-scheduler.ts, system-clock.ts,
                                browser-environment.ts (détection Safari)
      ui/                       bridge-status-panel.tsx, use-bridge-connection.ts (hook = composition)
    agent-sessions/ permissions/ organisation/   (à venir, même découpage)
  shared/ui/                    composants d'interface génériques (à venir)
  testing/                      doubles de ports (hors seuil)
```

Règles propres au web : `"use client"` uniquement dans `ui/` (et `app/` si nécessaire) ; `domain` et
`application` sont importables côté serveur comme côté client puisqu'ils n'utilisent ni React ni le
navigateur ; un hook React est un adapter `ui` qui instancie les adapters et appelle l'application.

## TDD

1. **Rouge** : écrire d'abord un test qui échoue pour le comportement voulu (dans `domain` ou
   `application`), le lancer et constater l'échec pour la bonne raison.
2. **Vert** : le minimum de code pour le faire passer.
3. **Refactor** : nettoyer code et test, tests toujours verts.

| Niveau       | Quoi                                | Comment                                                                                                                                                          | Part         |
| ------------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Domaine      | entités, objets-valeur, politiques  | fonctions pures, entrées → sorties ; aucun double, aucune fausse minuterie (l'horloge est un paramètre)                                                          | la majorité  |
| Application  | cas d'usage                         | doubles de ports écrits à la main (`src/testing/`) : `FakeClock`, `ManualScheduler`, `FakeSessionLauncher`, `InMemoryPairingStore`… ; pas de `vi.mock` de module | beaucoup     |
| Adapters     | `infrastructure`, `interface`, `ui` | contre la vraie technologie isolée : dossier temporaire (`fs`), `ws` sur le port 0, `query` simulée (SDK), `localStorage` factice                                | quelques-uns |
| Bout en bout | bridge complet via WebSocket        | les `server.*.test.ts` actuels : filet de sécurité de la migration                                                                                               | très peu     |

- Tests colocalisés (`x.ts` → `x.test.ts`), noms en français (`it("refuse une deuxième tâche pour le
même agent")`).
- Un bug corrigé commence par un test qui le reproduit.
- Seuil : 90 % sur `domain` et `application`, vérifié par `pnpm test`. Les adapters n'ont pas de seuil
  mais restent testés.

## Cartographie fichier actuel → couche cible

### Bridge (#25)

| Fichier actuel                                                                                                                                     | Contenu                                                       | Cible                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent-runner.ts` — `Session`, règles d'`assign` (ordre des refus, capacité, agents en arrêt), `finish` idempotent                                 | état et invariants des sessions                               | `domain/sessions/agent-session.ts`, `session-pool.ts`                                                                                                                                                                                                                                              |
| `agent-runner.ts` — `describeToolUse`, `READ_TOOLS`, `EDIT_TOOLS`                                                                                  | activité d'un appel d'outil                                   | `domain/sessions/activity.ts`                                                                                                                                                                                                                                                                      |
| `agent-runner.ts` — `PendingPermission.settle`, messages `DENY_*`                                                                                  | cycle de vie d'une demande                                    | `domain/permissions/permission-request.ts`                                                                                                                                                                                                                                                         |
| `agent-runner.ts` — `assign`, `interrupt`, `respond`, `shutdown`, `buildCanUseTool`, `pendingPermission*`                                          | orchestration                                                 | `application/assign-task.ts`, `interrupt-agent.ts`, `respond-to-permission.ts`, `shutdown.ts`, `request-permission.ts`, `replay-pending-permissions.ts` (`randomUUID` → `IdGenerator`, `Date.now`/`setTimeout` → `Clock`/`Scheduler`, `console.error` → `Logger`, `emit` → `DomainEventPublisher`) |
| `agent-runner.ts` — `query`, `buildOptions`, `handleMessage`, `flattenToolResultContent`, `QueryFn`                                                | SDK Claude                                                    | `infrastructure/claude-sdk/claude-agent-session-launcher.ts`, `sdk-message-mapper.ts`                                                                                                                                                                                                              |
| `agent-runner.ts` — construction des `BridgeEvent` (troncature, `truncated`)                                                                       | transport                                                     | `interface/ws/event-mapper.ts`                                                                                                                                                                                                                                                                     |
| `tool-guard.ts` — `decideToolUse` (ordre), `INTERACTIVE_TOOLS`, `FILE_TOOL_PATH_FIELDS`, `WRITE_TOOLS`, `AUTO_EXECUTED_PATHS`, `autoApprovedTools` | décision pure                                                 | `domain/permissions/tool-guard.ts`, `tool-catalog.ts`, `approval-policy.ts` ; `domain/workspace/protected-paths.ts`                                                                                                                                                                                |
| `tool-guard.ts` — `checkConfinement`, `relativeSegments`, `writesAutoExecutedFile` (motifs Glob, `node:path`)                                      | confinement avec résolution de chemins                        | `application/guard-tool-use.ts` (via `WorkspaceFileSystem`, `node:path` autorisé)                                                                                                                                                                                                                  |
| `tool-guard.ts` — `buildToolGuardHook`                                                                                                             | format du hook SDK                                            | `infrastructure/claude-sdk/`                                                                                                                                                                                                                                                                       |
| `workspace.ts` — `isInside`                                                                                                                        | appartenance d'un chemin                                      | `domain/workspace/path-segments.ts` (sur segments, sans `node:path`)                                                                                                                                                                                                                               |
| `workspace.ts` — `resolveTargetRealPath`, `isPathInsideWorkspace`, `realpathSync`/`lstatSync`/`statSync`                                           | accès disque                                                  | `infrastructure/fs/node-workspace-file-system.ts`                                                                                                                                                                                                                                                  |
| `workspace.ts` — `resolveWorkingDirectory`                                                                                                         | règle (dans la racine, dossier existant, message sans chemin) | `application/assign-task.ts` + `domain/workspace` ; accès disque via le port                                                                                                                                                                                                                       |
| `config.ts` — `assertWorkspaceRootAllowed`                                                                                                         | invariants de la racine                                       | `domain/workspace/workspace-root.ts`                                                                                                                                                                                                                                                               |
| `config.ts` — `loadConfig`, `normalizeOrigin` ; `resolveWorkspaceRoot`                                                                             | environnement ; `mkdir` + `realpath`                          | `infrastructure/config/load-config.ts` ; `infrastructure/fs/`                                                                                                                                                                                                                                      |
| `server.ts` — `WebSocketServer`, `verifyClient`, heartbeat, `rawToString`, `broadcast`                                                             | transport entrant                                             | `interface/ws/bridge-server.ts`                                                                                                                                                                                                                                                                    |
| `server.ts` — ordre des refus d'appairage                                                                                                          | règle de poignée de main                                      | `domain/connection/handshake.ts` + `application/authenticate-connection.ts`                                                                                                                                                                                                                        |
| `server.ts` — `generateToken`, `tokensMatch`                                                                                                       | crypto                                                        | `infrastructure/system/crypto-pairing-secrets.ts`                                                                                                                                                                                                                                                  |
| `server.ts` — aiguillage des commandes                                                                                                             | dispatch                                                      | `interface/ws/command-dispatcher.ts`                                                                                                                                                                                                                                                               |
| `validation.ts`                                                                                                                                    | validation des DTO entrants                                   | `interface/ws/command-parser.ts`                                                                                                                                                                                                                                                                   |
| `permission-text.ts`                                                                                                                               | présentation des demandes (titre, détail, neutralisation)     | `interface/ws/permission-text.ts`                                                                                                                                                                                                                                                                  |
| `truncate.ts`                                                                                                                                      | limites de transport                                          | `interface/ws/truncate.ts`                                                                                                                                                                                                                                                                         |
| `event-log.ts` — `formatEventLog` ; `summarizeToolInput`                                                                                           | journal ; cible d'un outil                                    | `interface/log/event-log.ts` ; `domain/sessions/tool-target.ts`                                                                                                                                                                                                                                    |
| `index.ts`                                                                                                                                         | démarrage, signaux                                            | `main.ts` (racine de composition)                                                                                                                                                                                                                                                                  |
| `*.test.ts`                                                                                                                                        | tests                                                         | suivent leur sujet ; `agent-runner.*.test.ts` éclatés en tests de domaine, de cas d'usage (doubles) et d'adapter SDK ; `server.*.test.ts` conservés tels quels jusqu'à la fin                                                                                                                      |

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
   `index.ts` → `main.ts`.
7. Supprimer les façades, puis interdire `^@open-space/shared$` dans `domain` / `application`.

### Web (#26)

| Fichier actuel                                                                                                                              | Contenu                           | Cible                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/layout.tsx`, `app/page.tsx`                                                                                                            | routage, métadonnées, composition | restent dans `src/app` ; `page.tsx` importe `@/features/bridge-connection/ui/bridge-status-panel`                                                          |
| `components/bridge-status.tsx` — composant, `LABELS`, `DOT`, `rejectionMessage`, `formatTime`                                               | présentation                      | `features/bridge-connection/ui/bridge-status-panel.tsx`                                                                                                    |
| `components/bridge-status.tsx` — `isSafari`, `window.location`                                                                              | API du navigateur                 | `features/bridge-connection/infrastructure/browser-environment.ts`                                                                                         |
| `components/bridge-status.tsx` — validation du port                                                                                         | règle                             | `features/bridge-connection/domain/pairing.ts` (`isValidPort`)                                                                                             |
| `lib/bridge/client.ts` — `BridgeStatus`, `BridgeState`, `INITIAL_BRIDGE_STATE`, transitions (`hello`, `rejected`, refus fatal, `heartbeat`) | machine à états                   | `features/bridge-connection/domain/connection-state.ts`                                                                                                    |
| `lib/bridge/client.ts` — `computeBackoff`                                                                                                   | politique de reconnexion          | `features/bridge-connection/domain/backoff.ts` (aléa en paramètre)                                                                                         |
| `lib/bridge/client.ts` — `createBridgeClient` (ouverture, chien de garde, reconnexion, `app.hello`, `send`)                                 | orchestration                     | `features/bridge-connection/application/bridge-connection.ts` (ports `BridgeTransport`, `Scheduler`, `Clock`, `Random`)                                    |
| `lib/bridge/client.ts` — `WebSocketLike`, `globalThis.WebSocket`, `parseBridgeEvent`, `JSON`                                                | transport                         | `features/bridge-connection/infrastructure/browser-websocket-transport.ts`                                                                                 |
| `lib/bridge/storage.ts` — `isValidPort`, `StoredPairing`                                                                                    | règle, objet-valeur               | `features/bridge-connection/domain/pairing.ts`                                                                                                             |
| `lib/bridge/storage.ts` — `loadPairing`, `savePairing`, `clearPairing`                                                                      | `localStorage`                    | `features/bridge-connection/infrastructure/local-storage-pairing-store.ts`                                                                                 |
| `lib/bridge/storage.ts` — `defaultPort`, `bridgeUrl`                                                                                        | environnement, URL                | `features/bridge-connection/infrastructure/bridge-endpoint.ts`                                                                                             |
| `lib/bridge/use-bridge-connection.ts`                                                                                                       | hook React (état, composition)    | `features/bridge-connection/ui/use-bridge-connection.ts`                                                                                                   |
| `lib/bridge/client.test.ts`                                                                                                                 | tests                             | éclaté : domaine (backoff, transitions), application (`FakeWebSocket` devient un `FakeTransport` + `ManualScheduler`), infrastructure (`parseBridgeEvent`) |

**Ordre conseillé (#26)** : (1) extraire `domain/` (`pairing`, `backoff`, `connection-state`) en TDD,
`client.ts` les importe ; (2) créer les ports et `application/bridge-connection.ts`, `client.ts`
devient l'adapter `browser-websocket-transport` ; (3) adapters `localStorage` et endpoint ; (4)
déplacer composant et hook dans `ui/`, mettre à jour `page.tsx`, supprimer `lib/` et `components/`.
Le comportement visible (statuts, messages, reconnexion) reste identique à chaque étape.

## Conséquences

- Plus de fichiers et quelques traductions (DTO ⇄ domaine) ; en échange, chaque règle métier se
  teste en millisecondes, sans SDK ni réseau, et les frontières sont vérifiées en CI.
- Un agent qui ajoute du code doit d'abord choisir sa couche ; le lint le corrige s'il se trompe.
- Les modifications du protocole restent soumises à `/protocol-change` ; elles ne touchent plus que
  `contracts/` et les mappers des deux apps.
