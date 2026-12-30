/**
 * Shared kernel — contexte « Connexion app ↔ bridge » : règles que le web et le bridge doivent
 * partager à l'identique (une version ou un délai qui diverge entre les deux est un bug). Les
 * contrats de transport (`contracts/protocol.ts`) les réexportent (voir docs/architecture.md).
 */

/**
 * Plus haute version du protocole WebSocket parlée par ce build. Chaque build parle toute la plage
 * [`MIN_PROTOCOL_VERSION`, `PROTOCOL_VERSION`] ; la poignée de main retient la plus haute version
 * commune (règles dans docs/architecture.md, « Compatibilité du protocole »). Un ajout ou un
 * changement de `contracts/protocol.ts` l'incrémente, dans le même `/protocol-change`.
 *
 * Historique :
 *  - v1 (#2) : appairage, heartbeat.
 *  - v2 (#3) : `task.assign` embarque la config de l'agent et le dossier de travail ; cycle de vie
 *    des tâches (`task.started`, `task.rejected`, `task.failed`), `agent.tool_result`, usage.
 *  - v3 (#4) : validation des outils par l'utilisateur. `task.assign.agent.toolApproval` requis ;
 *    `permission.request` enrichie (`taskId`, `toolUseId`, `title`, `expiresAt`…),
 *    `permission.response.message`, nouvel événement `permission.resolved`, `error.requestId`.
 *    Les outils hors `allowedTools` ne sont plus refusés d'office mais soumis à l'utilisateur.
 *  - v4 (#56) : identifiant de tentative `attemptId` (`task.assign` et événements du cycle de vie
 *    `task.started`, `task.rejected`, `task.completed`, `task.failed`) ; nouvel événement
 *    `bridge.snapshot` (sessions en cours, fins récentes rejouées, capacité), émis juste après
 *    `bridge.hello` ; `agent.status.detail` borné (`MAX_ACTIVITY_DETAIL_LENGTH`).
 *  - v5 (#47) : appairage par code court (`app.pair`, `bridge.paired`, refus `invalid_code` et
 *    `too_many_attempts`, codes 4005 et 4006) ; liste des projets (`projects.list`,
 *    `projects.listed`).
 *  - v6 (#88) : décision du CEO (`ceo.decide`, `ceo.thinking`, `ceo.decided`, `ceo.failed`).
 *    Ajout pur, mais l'app v6 en dépend : un bridge v5 est refusé proprement (`protocol_mismatch`)
 *    plutôt que de répondre `error` à une commande inconnue.
 *  - v7 (#72) : verdict d'étape. `task.assign.stepKind` facultatif (`work` | `check`, absent =
 *    `work`) ; `task.completed.verdict` (`StepVerdict`) présent pour une étape `check`. Champs
 *    facultatifs, mais l'app v7 en dépend : un bridge v6 ignorerait `stepKind` et ne rendrait jamais
 *    de verdict (chaque contrôle finirait « verdict manquant ») ; il est refusé proprement
 *    (`protocol_mismatch`).
 *  - v8 (#117) : outils des sessions. `task.assign.tools` facultatif (références `SessionToolRef`,
 *    sans secret) ; `task.started.unavailableTools` ; demande de liaison `tool.link` et état
 *    `tools.check` → `tools.checked` ; événement `tool.status`. Ajouts purs, mais l'app v8 en dépend :
 *    un bridge v7 ignorerait `tools` (sessions sans connecteurs, sans erreur) et répondrait `error`
 *    aux demandes de liaison ; il est refusé proprement (`protocol_mismatch`).
 *  - v9 (#120) : navigateur piloté par les agents. Événements `browser.frame` (aux seules connexions
 *    qui regardent), `browser.action` (journal) et `browser.state` ; commandes `browser.watch`,
 *    `browser.unwatch`, `browser.stop`, `browser.takeover`, `browser.resume` ;
 *    `task.assign.browser` facultatif (liste de domaines autorisés). L'outil `browser` n'est plus
 *    `unsupported`. Ajouts purs, mais l'app v9 en dépend : un bridge v8 répondrait `unsupported`
 *    pour le navigateur et `error` aux commandes `browser.*` ; il est refusé proprement
 *    (`protocol_mismatch`).
 *  - v10 (#125) : modèles accessibles au compte. Commande `models.check` → réponse
 *    `models.checked` (`ModelAvailability` : alias `MODEL_ALIASES` accessibles, ou `unknown`), à
 *    l'émetteur seul ; aucun identifiant de version ne quitte le bridge. Ajout pur, mais l'app v10
 *    en dépend : un bridge v9 répondrait `error` à `models.check` ; il est refusé proprement
 *    (`protocol_mismatch`).
 *  - v11 (#124) : livrables. `task.completed.deliverables` / `deliverablesTruncated` facultatifs
 *    (`DeliverableReport` : métadonnées seulement, relayées au serveur avec la fin de tâche) ;
 *    commandes `deliverable.read` (contenu en morceaux base64 `deliverable.chunk`) et
 *    `deliverable.reveal` (`deliverable.revealed`), échecs `deliverable.failed`, tous à l'émetteur
 *    seul et jamais relayés. Ajouts purs, mais l'app v11 en dépend : un bridge v10 ne remonterait
 *    aucun livrable et répondrait `error` aux `deliverable.*` ; il est refusé proprement
 *    (`protocol_mismatch`).
 *  - v12 (#163) : connexion de Claude sur l'ordinateur. Commande `claude.check` → réponse
 *    `claude.checked` (`ClaudeSignInStatus` : `signed_in` | `signed_out` | `unknown`) à l'émetteur
 *    seul, jamais relayée ; la méthode d'identification ne quitte pas le bridge. Ajout pur, mais un
 *    bridge v11 répondrait `error` à `claude.check` ; il est refusé proprement (`protocol_mismatch`).
 *  - v13 (#155) : plage de compatibilité négociée. `app.hello` / `app.pair` : `protocolVersion`
 *    devient le **minimum** de l'app et `maxProtocolVersion` (facultatif, absent = minimum) son
 *    maximum ; `bridge.hello.protocolVersion` porte la version négociée, `bridge.hello.launchMode`
 *    le mode de lancement. Refus `protocol_mismatch` enrichi (`minProtocolVersion`, `outdated`,
 *    `launchMode`, `maintenance` : session de maintenance réservée à la mise à jour). Commande
 *    `bridge.update` → réponse `bridge.update_status` à l'émetteur seul. Compatible avec v12 dans
 *    les deux sens (`MIN_PROTOCOL_VERSION = 12`) : un site v13 envoie `protocolVersion: 12`, que la
 *    comparaison stricte d'un bridge v12 accepte. À partir de v13, un ajout ne refuse plus le pair
 *    plus ancien : chaque côté n'utilise une fonction que si la version négociée la contient.
 *  - v14 (#15) : utilisation de Claude. Événement `claude.usage` (`ClaudeUsage` : fenêtres
 *    `session` et `week`, pourcentage, remise à zéro, niveau), diffusé à chaque changement et rejoué
 *    à la connexion juste après `bridge.snapshot` ; raison d'échec `usage_limit` (limite atteinte
 *    pendant une tâche, au lieu de `execution_error`). Aucune commande. Ajout pur, négocié
 *    (`CLAUDE_USAGE_PROTOCOL_VERSION`) : un bridge v14 n'émet ni l'un ni l'autre vers un site
 *    v12 / v13 ; un site v14 face à un bridge v12 / v13 n'a simplement pas de jauge.
 *  - v15 (#153) : composants React compilés. `deliverable.read.mode` facultatif (`raw` par défaut,
 *    `compiled` : le bridge compile localement un `.jsx` / `.tsx` en un bundle autonome, renvoyé dans
 *    les `deliverable.chunk` existants) ; raisons d'échec `unsupported_import` (`module`) et
 *    `compile_error` (`message`) de `deliverable.failed`. Ajout pur, négocié
 *    (`REACT_COMPONENT_PROTOCOL_VERSION`) : un site v15 n'envoie `mode` qu'à un bridge v15 (un bridge
 *    v14 l'ignorerait et rendrait la source) ; un bridge v15 refuse `compiled` (`invalid_request`)
 *    d'une connexion négociée plus bas. Audio, vidéo et bureautique : lecture brute inchangée.
 *  - v16 (#148) : outils installés dans Claude. Commande `tools.discover` → réponse
 *    `tools.discovered` (états des sources, entrées sans secret, `truncated`) ; commande
 *    `tools.store_secrets` → réponse `tools.secrets_stored` (issue par entrée, sans valeur) ; toutes
 *    deux à l'émetteur seul, jamais relayées. Ajout pur, négocié (`TOOL_DISCOVERY_PROTOCOL_VERSION`) :
 *    un site v16 n'envoie ces commandes qu'à un bridge v16 (sinon pas de bouton d'import) ; un bridge
 *    v16 les refuse (`error`) d'une connexion négociée plus bas.
 *  - v17 (#126) : discussion avec le CEO. Commande `ceo.message` (message, historique borné, résumé,
 *    contexte de l'entreprise, modèle) → `ceo.delta` (texte au fil de l'eau), `ceo.proposal`
 *    (proposition de tâche, au plus une), puis `ceo.done` (réponse complète, `usage`) ou
 *    `ceo.chat_failed` ; commande `ceo.chat_cancel`. Tout à l'émetteur seul, jamais relayé. Ajout
 *    pur, négocié (`CEO_CHAT_PROTOCOL_VERSION`) : un site v17 ne propose « Messages » qu'à un bridge
 *    v17 (sinon CEO indisponible) ; un bridge v17 refuse ces commandes (`error`) d'une connexion
 *    négociée plus bas.
 *  - v18 (#69) : outils permis d'un agent. `AgentSessionConfig.requestableTools` facultatif : liste
 *    FERMÉE des outils intégrés que l'agent peut demander en plus de ses outils auto-approuvés ; tout
 *    autre outil intégré est refusé par le bridge sans `permission.request` (`FORBIDDEN_TOOL_MESSAGE`
 *    renvoyé à l'agent, refus visible dans les `agent.tool_use` / `agent.tool_result` existants).
 *    Outils MCP inchangés (gouvernés par `task.assign.tools`). Absent = comportement d'avant v18.
 *    Aucun message nouveau. Ajout pur, négocié (`REQUESTABLE_TOOLS_PROTOCOL_VERSION`) : un site v18
 *    ne l'envoie qu'à un bridge v18 ; face à un bridge v12 à v17 il assigne quand même et refuse
 *    lui-même toute `permission.request` d'un outil interdit. Un bridge v18 applique la liste dès
 *    qu'elle est présente et valide, quelle que soit la version négociée (elle ne fait que
 *    restreindre).
 *  - v19 (#191, retiré en v27 par #290) : connexion OAuth des connecteurs distants. `ToolLinkStatus` gagne `connecting`
 *    (accord local donné, page de connexion du service ouverte dans le navigateur de l'ordinateur) ;
 *    `tool.link.method` facultatif (`ToolLinkMethod` : `auto` par défaut, `access_key` pour imposer
 *    la clé saisie sur l'ordinateur). Aucun message nouveau, aucun jeton dans le protocole. Ajout
 *    pur, négocié (`OAUTH_CONNECTION_PROTOCOL_VERSION`) : un bridge v19 envoie
 *    `awaiting_local_approval` (même `message`) au lieu de `connecting` à une connexion négociée
 *    plus bas, et fait la connexion OAuth quelle que soit la version négociée (seul le statut est
 *    adapté) ; un site v19 n'envoie `method` qu'à un bridge v19, et face à un bridge v12 à v18
 *    affiche « mettez à jour l'assistant pour vous connecter » au lieu de la connexion en un clic.
 *    Un bridge v19 applique `access_key` dès qu'il est présent et valide (il ne fait que
 *    restreindre).
 *  - v20 (#192, retiré en v27 par #290) : sonde d'une adresse de serveur MCP. Commande `tools.probe { requestId, url }` →
 *    réponse `tools.probed` à l'émetteur seul (`ToolProbeOutcome`, `transport` pour `open` et parfois
 *    `oauth` / `key_required`, `serverName` neutralisé pour `open`), jamais relayée ; aucun corps,
 *    en-tête ni texte du serveur sondé. Ajout pur, négocié (`TOOL_PROBE_PROTOCOL_VERSION`) : un site
 *    v20 n'envoie `tools.probe` qu'à un bridge v20 (sinon formulaire « Avancé ») ; un bridge v20 la
 *    refuse (`error` avec `requestId`) d'une connexion négociée plus bas.
 *  - v21 (#207, niveaux par connecteur retirés en v27 par #290) : niveaux par connecteur. `AgentSessionConfig.connectorLevels` facultatif
 *    (identifiant de connecteur → `ConnectorLevel` : `never` | `ask` | `auto`, au plus
 *    `MAX_CONNECTOR_LEVELS`) : les outils `mcp__<id>__…` d'un connecteur de la session suivent son
 *    niveau, indépendamment de `toolApproval` (`never` : refus sans demande ; `ask` : toujours
 *    demandé ; `auto` : jamais demandé ; sans réglage : automatique si annoté lecture seule, sinon
 *    demandé). Aucun message nouveau. Ajout pur, négocié (`CONNECTOR_LEVELS_PROTOCOL_VERSION`) : un
 *    site v21 ne l'envoie qu'à un bridge v21 ; un bridge v12 à v20 ne le reçoit donc jamais (il
 *    l'ignorerait) et garde l'ancien comportement. Extension avant publication (même version) :
 *    `permission.response.alwaysAllow?: true` (seulement avec `allow: true`) « Toujours
 *    autoriser » : le bridge relève, pour le reste de la session, le droit de
 *    `alwaysAllowTargetOf(tool)` (connecteur relié → `auto` ; capacité hors web → ses outils sans
 *    demande), sauf web, connecteur `never` / non relié, outil sans cible ou fichier auto-exécuté
 *    (simple accord). Le site ne l'envoie qu'à un bridge v21. Hors protocole, le bridge v21 exécute
 *    aussi toujours sans demande les outils de `SILENT_OPERATING_TOOLS` (pas `Skill`, demandé).
 *  - v22 (#209) : skills de l'espace de travail. Le bridge découvre les skills
 *    (`.claude/skills/<nom>/SKILL.md`) du dossier de la tâche et de ses parents jusqu'à la racine de
 *    l'espace de travail, et les fournit à la session par un plugin local synthétique
 *    (`WORKSPACE_SKILLS_PLUGIN_NAME`), toujours sans `settingSources`. `AgentSessionConfig.skillLevels`
 *    facultatif (nom de skill → `SkillLevel` : `never` | `ask` | `auto`, au plus `MAX_SKILL_LEVELS`) :
 *    un appel de `Skill` pour une skill de l'espace de travail suit son niveau (sans réglage :
 *    demandé). `AlwaysAllowTarget` gagne `{ kind: "skill", skill }` et `alwaysAllowTargetOf` prend
 *    l'entrée de l'outil : `permission.response.alwaysAllow` sur un appel `Skill` relève cette skill
 *    à `auto` pour le reste de la session. Aucun message nouveau : le site ne reçoit pas la liste des
 *    skills (la fiche montre les skills réglées). Ajout pur, négocié
 *    (`SKILL_LEVELS_PROTOCOL_VERSION`) : un site v22 n'envoie `skillLevels` qu'à un bridge v22 ; un
 *    bridge v21 traite `alwaysAllow` sur `Skill` comme un simple accord (comportement v21).
 *  - v23 (#212) : actions d'organisation d'un agent. `task.assign.organisation` facultatif
 *    (`AgentOrganisationContext` : bureaux, équipe sans le CEO, profondeur de la tâche, créations
 *    restantes) : sa présence ouvre à la session les outils `list_team` / `create_task` du serveur
 *    interne `ORGANISATION_MCP_SERVER_NAME`, toujours exécutés sans demande
 *    (`SILENT_ORGANISATION_TOOLS`). Événement `agent.action` (demande validée, diffusé aux
 *    connexions v23, rejoué à une nouvelle connexion tant qu'il attend) et commande
 *    `agent.action_result` (issue `AgentActionOutcome` ; `requestId` inconnu ou déjà résolu : ignoré
 *    sans erreur ; première réponse définitive gagnante, `unavailable` non définitif ; délai
 *    `AGENT_ACTION_TIMEOUT_MS`). Ajout pur, négocié (`AGENT_ACTIONS_PROTOCOL_VERSION`) : un site v23
 *    n'envoie `organisation` qu'à un bridge v23 ; un bridge v23 n'émet `agent.action` que vers une
 *    connexion négociée v23 et refuse `agent.action_result` (`error`) en dessous. Conçu pour
 *    s'étendre aux workflows (#213) : nouvelles sortes d'action discriminées par `kind`.
 *  - v24 (#213) : workflows créés et lancés par un agent, sur le même canal. Contexte
 *    `task.assign.organisation.workflows` facultatif (`AgentWorkflowContext` : catalogue des
 *    workflows de l'entreprise, au plus `MAX_ORGANISATION_WORKFLOWS`, et budgets restants) : sa
 *    présence ouvre `list_workflows` / `create_workflow` / `start_workflow` et
 *    `create_task.workflowId`, toujours exécutés sans demande (`silentOrganisationTools`). Sortes
 *    d'action `create_workflow` / `start_workflow` et résultats de même sorte ; `create_task` lancé
 *    dans un workflow rend une tâche « En cours » avec `workflowRun` ; codes de refus
 *    `unknown_workflow`, `workflow_not_launchable`, `task_not_launchable`. Ajout pur, négocié
 *    (`AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION`) : un site v24 n'envoie `workflows` qu'à un bridge
 *    v24 ; un bridge v24 n'émet (ni ne rejoue) une action que vers une connexion dont la version
 *    atteint `agentActionProtocolVersion(action)`, et refuse (`error`) la réponse d'une connexion
 *    inférieure.
 *  - v25 (#216) : connexion à Claude lancée depuis le site. Commande `claude.login` (sans champ) →
 *    réponse à l'émetteur seul `claude.login_started` (terminal ouvert sur l'ordinateur, `/login`
 *    du binaire Claude) ou `claude.login_failed` (`ClaudeLoginFailureReason` : `binary_not_found` |
 *    `no_terminal`), jamais relayée ; ni chemin, ni texte libre, ni donnée de compte. Raison d'échec
 *    `not_signed_in` (identifiants Claude absents, expirés ou refusés) de `task.failed`,
 *    `ceo.failed` et `ceo.chat_failed`, au lieu de `execution_error`. Ajout pur, négocié
 *    (`CLAUDE_LOGIN_PROTOCOL_VERSION`) : un site v25 n'envoie `claude.login` qu'à un bridge v25
 *    (sinon instruction texte, sans bouton) ; un bridge v25 refuse `claude.login` (`error`) d'une
 *    connexion négociée plus bas et y rend `not_signed_in` par `execution_error` (même `message`),
 *    y compris dans le rejeu de `bridge.snapshot`.
 *  - v26 : jamais publiée sur `main`. Réservée par la branche d'épopée non fusionnée
 *    `issue-223-ceo-propose-routine` (proposition de routine par le CEO), dont tout build (préversion
 *    Vercel, essai local) parle « v26 » avec un autre sens : la sauter évite qu'un tel build négocie
 *    v26 avec un pair #290 sur deux contrats différents (il est refusé proprement). Cette épopée se renumérote au-dessus de v27 à
 *    son rebasage (son ajout doit contenir le contrat #290, puisque le minimum est 27) : c'est la v30.
 *  - v27 (#290) : Claude Code (CLI) devient la seule source des connecteurs MCP. Commandes
 *    `connectors.list` (`refresh?`), `connector.add` (`ClaudeConnectorDraft`, sans secret, après
 *    accord LOCAL), `connector.login` (`claude mcp login` dans un terminal de l'ordinateur) et
 *    `connector.remove` (portée `user` seulement, après accord local) ; événements
 *    `connectors.listed` (`ClaudeConnector`, à l'émetteur puis diffusé à chaque changement),
 *    `connector.added` / `connector.add_failed`, `connector.login_started` /
 *    `connector.login_failed`, `connector.removed` / `connector.remove_failed`. RETRAITS : forme
 *    connecteur de `SessionToolRef` (`task.assign.tools`, `tools.check`, `tool.link`),
 *    `tool.link.method`, statuts `connecting` / `expired`, `tools.store_secrets` /
 *    `tools.secrets_stored`, `tools.probe` / `tools.probed`, `AgentSessionConfig.connectorLevels`,
 *    entrées connecteur et sources de configuration MCP de `tools.discovered` (plugins seulement).
 *    « Toujours autoriser » sur un outil de connecteur vaut pour la session seulement
 *    (`AlwaysAllowTarget` `{ kind: "connector", server }`). Changement NON rétrocompatible :
 *    `MIN_PROTOCOL_VERSION` monte à 27 (rupture assumée, décision #290) ; un site ou un bridge plus
 *    ancien voit l'invitation existante à mettre à jour (`protocol_mismatch`, session de maintenance
 *    pour `bridge.update`). Le site (Vercel) et l'app de bureau sont publiés ensemble.
 *  - v28 (#297, #292 étape 2) : autorisation automatique d'un connecteur. Commande `connector.trust`
 *    `{ name, trusted }` (l'activation exige un accord LOCAL, la désactivation aucun), réponses
 *    `connector.trusted` / `connector.trust_failed` (`ClaudeConnectorTrustFailureReason`), champ
 *    `autoAllowed` de `ClaudeConnector` dans `connectors.listed`. Ajout pur, négocié
 *    (`CONNECTOR_TRUST_PROTOCOL_VERSION`) : un site v27 ne reçoit pas `autoAllowed` et ne peut pas
 *    envoyer la commande ; `MIN_PROTOCOL_VERSION` reste à 27.
 *  - v29 (#358, #355 étape 3) : import des connecteurs de Claude Desktop vers Claude Code. Commandes
 *    `connectors.discover_claude_desktop` (sans champ) et `connector.import` `{ requestId, entryId }`,
 *    événements `connectors.claude_desktop_discovered` (`ClaudeDesktopConnectorEntry`, état de la
 *    source), `connector.imported` et `connector.import_failed` (`ClaudeDesktopImportFailureReason`),
 *    tous trois à l'émetteur seul ; `connectors.listed` reste diffusé après un import réussi. Aucun
 *    secret, chemin, argument, nom de variable ni empreinte ne transite ; seul `entryId`, identifiant
 *    opaque, désigne une entrée. Ajout pur, négocié (`CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION`) : un
 *    site v28 ne peut pas envoyer les commandes (`error`) ; `MIN_PROTOCOL_VERSION` reste à 27.
 *  - v30 (#223) : proposition de routine par le CEO (l'épopée qui avait réservé v26). `ceo.proposal`
 *    et `ceo.done.proposal` peuvent porter une `CeoRoutineProposal` (`kind: "routine"`), et
 *    `CeoChatProposalTrace.kind` rappelle une routine dans l'historique. Ajout pur, négocié
 *    (`CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION`) : un bridge v30 n'offre l'outil `propose_routine`
 *    qu'à un site v30 ; un site v30 n'envoie `kind` qu'à un bridge v30. `MIN_PROTOCOL_VERSION`
 *    reste à 27.
 *  - v31 (#301) : proposition de recrutement par le CEO. `ceo.message.context` peut porter
 *    `recruitableProfiles` et, par bureau, `seats` et `headcount` ; `ceo.proposal` et
 *    `ceo.done.proposal` peuvent porter une `CeoRecruitmentProposal` (`kind: "recruitment"`). Ajout
 *    pur, négocié (`CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION`) : un bridge v31 n'offre l'outil
 *    `propose_recruitment` qu'à un site v31 ; un site n'envoie les nouveaux champs qu'à un bridge
 *    v31. `MIN_PROTOCOL_VERSION` reste à 27.
 *  - v32 (#326) : question d'un agent à l'utilisateur. Événement `task.question` : l'agent a appelé
 *    `ask_user` (serveur interne `QUESTION_MCP_SERVER_NAME`), ce qui TERMINE la tentative à la place de
 *    `task.completed` / `task.failed` ; rejoué dans `bridge.snapshot.finished`. La réponse n'a pas de
 *    message : elle repart dans `task.assign.prompt` d'une nouvelle tentative. Ajout pur, négocié
 *    (`AGENT_QUESTIONS_PROTOCOL_VERSION`) : un bridge v32 n'offre l'outil qu'à une tâche confiée par un
 *    site v32, et n'envoie (ni ne rejoue) l'événement à une connexion plus ancienne.
 *    `MIN_PROTOCOL_VERSION` reste à 27.
 *  - v33 (#329) : discussion avec un agent, hors de toute tâche, en lecture seule. Commandes
 *    `agent.chat` et `agent.chat_cancel` ; événements `agent.chat_delta`, `agent.chat_done` et
 *    `agent.chat_failed`, à l'émetteur seul. Ajout pur, négocié (`AGENT_CHAT_PROTOCOL_VERSION`) : un
 *    site v33 ne les envoie qu'à un bridge v33. `MIN_PROTOCOL_VERSION` reste à 27.
 *  - v34 (#420) : message à un agent en tâche. Commande `task.message` (texte ajouté à la session en
 *    cours, sans l'interrompre) et événement `task.message_status` (`sent`, `read`, `rejected`).
 *    Ajout pur, négocié (`TASK_MESSAGE_PROTOCOL_VERSION`) : un site n'envoie la commande qu'à un
 *    bridge v34 (sinon le champ est désactivé) ; un bridge v34 n'envoie pas l'événement à une
 *    connexion plus ancienne. `MIN_PROTOCOL_VERSION` reste à 27.
 *  - v35 (#422) : pause d'une tâche. Commandes `task.pause` et `task.resume` (configuration actuelle de
 *    l'agent), événements `task.paused`, `task.resumed`, `task.control_rejected`, et champ facultatif
 *    `bridge.snapshot.paused`. Ajout pur, négocié (`TASK_PAUSE_PROTOCOL_VERSION`) : une connexion plus
 *    ancienne ne reçoit aucun de ces événements et voit une tâche en pause dans `running` (activité
 *    `idle`), pour ne pas la croire perdue. `MIN_PROTOCOL_VERSION` reste à 27.
 */
export const PROTOCOL_VERSION = 35;

/**
 * Plus basse version du protocole encore parlée par ce build. Elle n'augmente que lorsqu'un
 * changement non rétrocompatible (ou le retrait d'un message) ne peut plus être servi selon la
 * version négociée ; la monter abandonne les pairs plus anciens (refus `protocol_mismatch`).
 * Historique : 12 (#155) ; 27 (#290, retrait des connecteurs propres à Open Space). Toutes les
 * constantes `…_PROTOCOL_VERSION` ≤ 27 sont donc toujours atteintes ; elles restent comme trace.
 */
export const MIN_PROTOCOL_VERSION = 27;

/** Mode de lancement du bridge, annoncé dans `bridge.hello` et dans le refus `protocol_mismatch`. */
export type LaunchMode =
  /** Bridge embarqué dans l'application de bureau : il sait se mettre à jour (`bridge.update`). */
  | "desktop"
  /** Bridge lancé en ligne de commande : mise à jour manuelle (`git pull && pnpm install`). */
  | "cli";

/** Côté trop ancien quand les plages de protocole de l'app et du bridge sont disjointes. */
export type OutdatedSide = "app" | "bridge";

/** Étape de la mise à jour de l'assistant, rendue dans `bridge.update_status`. */
export type BridgeUpdateState =
  /** Recherche d'une mise à jour en cours. */
  | "checking"
  /** Aucune mise à jour disponible : l'assistant est déjà à jour. */
  | "up_to_date"
  /** Téléchargement en cours (`percent`). */
  | "downloading"
  /** Installation et redémarrage imminents : la connexion se ferme puis revient. */
  | "installing"
  /** Des agents travaillent (`runningAgents`) : rien n'est fait sans `force: true`. */
  | "busy"
  /** Mise à jour impossible depuis le site (bridge en ligne de commande ou sans programme de mise à jour). */
  | "unsupported"
  /** Échec de la recherche, du téléchargement ou de l'installation (sans détail). */
  | "failed";

/**
 * Durée de vie d'une session de maintenance (refus `protocol_mismatch` avec `maintenance: true`) :
 * au-delà, le bridge ferme la connexion.
 */
export const MAINTENANCE_SESSION_TIMEOUT_MS = 10 * 60_000;

/**
 * Version du protocole qui introduit `bridge.update` / `bridge.update_status` (#155) : la commande
 * n'est envoyée, et acceptée, que si la version négociée l'atteint (hors session de maintenance).
 */
export const BRIDGE_UPDATE_PROTOCOL_VERSION = 13;

/**
 * Version du protocole qui introduit l'utilisation de Claude (#15) : `claude.usage` et la raison
 * d'échec `usage_limit` ne sont émis que si la version négociée l'atteint ; en dessous, le site
 * n'affiche pas de jauge et le bridge rend `execution_error`.
 */
export const CLAUDE_USAGE_PROTOCOL_VERSION = 14;

/**
 * Version du protocole qui introduit la lecture compilée d'un composant React (#153) :
 * `deliverable.read.mode` n'est envoyé que si la version négociée l'atteint (en dessous, le site
 * garde l'onglet Code), et le bridge refuse `compiled` (`invalid_request`) en dessous.
 */
export const REACT_COMPONENT_PROTOCOL_VERSION = 15;

/**
 * Version du protocole qui introduit la découverte des outils installés dans Claude (#148) :
 * `tools.discover` et `tools.store_secrets` ne sont envoyées, et acceptées, que si la version
 * négociée l'atteint ; en dessous, le site n'affiche pas « Importer depuis mon Claude ».
 */
export const TOOL_DISCOVERY_PROTOCOL_VERSION = 16;

/**
 * Version du protocole qui introduit la discussion avec le CEO (#126) : `ceo.message` et
 * `ceo.chat_cancel` ne sont envoyées, et acceptées, que si la version négociée l'atteint ; en
 * dessous, le site affiche le CEO indisponible (« mettez à jour l'assistant »).
 */
export const CEO_CHAT_PROTOCOL_VERSION = 17;

/**
 * Version du protocole qui introduit les outils permis d'un agent (#69) :
 * `AgentSessionConfig.requestableTools` n'est envoyé que si la version négociée l'atteint ; en
 * dessous, le site refuse lui-même (`permission.response`, `FORBIDDEN_TOOL_MESSAGE`) toute demande
 * d'un outil interdit et signale que l'assistant doit être mis à jour pour un refus à la source.
 * Exception assumée au conditionnement : un bridge v18 applique la liste reçue même d'une connexion
 * négociée plus bas (une restriction ignorée serait le choix le moins sûr).
 */
export const REQUESTABLE_TOOLS_PROTOCOL_VERSION = 18;

/**
 * Version du protocole qui introduit les skills de l'espace de travail (#209) :
 * `AgentSessionConfig.skillLevels` n'est envoyé, et « Toujours autoriser » n'est proposé sur un appel
 * de `Skill`, que si la version négociée l'atteint ; en dessous, chaque appel de `Skill` reste un
 * simple accord. Un bridge v22 fournit les skills de l'espace de travail et applique les niveaux
 * reçus quelle que soit la version négociée : un site qui les envoie a négocié la v22.
 */
export const SKILL_LEVELS_PROTOCOL_VERSION = 22;

/**
 * Version du protocole qui introduit les actions d'organisation d'un agent (#212) :
 * `task.assign.organisation` n'est envoyé que si la version négociée l'atteint (en dessous : aucun
 * outil d'organisation) ; `agent.action` n'est émis que vers une connexion qui l'atteint, et
 * `agent.action_result` n'est accepté que d'elle (sinon `error` avec `requestId`). Un bridge v23
 * accepte `organisation` quelle que soit la version négociée : sans connexion v23, `create_task` est
 * refusé à l'appel, sans rien créer.
 */
export const AGENT_ACTIONS_PROTOCOL_VERSION = 23;

/**
 * Version du protocole qui introduit les workflows créés et lancés par un agent (#213) :
 * `task.assign.organisation.workflows` n'est envoyé que si la version négociée l'atteint (en
 * dessous : seuls `list_team` / `create_task`, sans `workflowId`) ; une action `create_workflow`,
 * `start_workflow` ou `create_task` avec `workflowId` n'est émise (et rejouée) que vers une
 * connexion qui l'atteint (`agentActionProtocolVersion`), et sa réponse n'est acceptée que d'elle
 * (sinon `error` avec `requestId`).
 */
export const AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION = 24;

/**
 * Version du protocole qui introduit la connexion à Claude lancée depuis le site (#216) :
 * `claude.login` n'est envoyée, et acceptée, que si la version négociée l'atteint (en dessous, le
 * site garde l'instruction texte « lancez `claude` puis `/login` », sans bouton, et le bridge répond
 * `error`) ; la raison d'échec `not_signed_in` (`task.failed`, `ceo.failed`, `ceo.chat_failed`)
 * n'est émise que vers une connexion qui l'atteint, sinon `execution_error` avec le même `message`.
 */
export const CLAUDE_LOGIN_PROTOCOL_VERSION = 25;

/**
 * Version du protocole qui introduit les connecteurs Claude Code (#290) : `connectors.list`,
 * `connector.add`, `connector.login` et `connector.remove` ne sont envoyées, et acceptées, que si la
 * version négociée l'atteint (sinon `error`). Égale à `MIN_PROTOCOL_VERSION` : toute connexion
 * acceptée l'atteint ; la vérification reste en défense en profondeur.
 */
export const CLAUDE_CONNECTORS_PROTOCOL_VERSION = 27;

/**
 * Version du protocole qui introduit l'autorisation automatique d'un connecteur (#297) :
 * `connector.trust` n'est acceptée, et `autoAllowed` n'est émis dans `connectors.listed`, que si la
 * version négociée l'atteint (sinon `error` / champ retiré).
 */
export const CONNECTOR_TRUST_PROTOCOL_VERSION = 28;

/**
 * Version du protocole qui introduit l'import des connecteurs de Claude Desktop (#358) :
 * `connectors.discover_claude_desktop` et `connector.import` ne sont acceptées que si la version
 * négociée l'atteint (sinon `error`, rien n'est lu ni écrit).
 */
export const CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION = 29;

/**
 * Version du protocole qui introduit la proposition de routine par le CEO (#223) : le bridge ne
 * déclare l'outil `propose_routine` que si la version négociée l'atteint, donc `ceo.proposal` /
 * `ceo.done.proposal` ne portent une `CeoRoutineProposal` (`kind: "routine"`) que vers une
 * connexion qui l'atteint ; en dessous, seules des propositions de tâche. Le site ne rappelle
 * `CeoChatProposalTrace.kind` qu'à cette version. Contrat figé par #224 (alors numéroté v26),
 * renuméroté v30 à la mise à jour de l'épopée sur `main` (v26 sautée, v27 à v29 prises).
 */
export const CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION = 30;

/**
 * Version du protocole qui introduit la proposition de recrutement par le CEO (#301) : le bridge ne
 * déclare l'outil `propose_recruitment` que si la version négociée l'atteint (et que le contexte
 * porte des profils recrutables) ; le site n'envoie `recruitableProfiles`, `seats` et `headcount`
 * qu'à partir de cette version.
 */
export const CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION = 31;

/**
 * Version du protocole qui introduit la question d'un agent (#326) : l'outil `ask_user` n'est offert
 * à la session que si la connexion qui envoie `task.assign` l'atteint, et `task.question` n'est émis
 * (et rejoué) que vers une connexion qui l'atteint.
 */
export const AGENT_QUESTIONS_PROTOCOL_VERSION = 32;

/**
 * Version du protocole qui introduit le message à un agent en tâche (#420) : `task.message` n'est
 * acceptée que si la version négociée l'atteint (sinon `error`, rien n'est transmis à l'agent), et
 * `task.message_status` n'est émis que vers une connexion qui l'atteint.
 */
export const TASK_MESSAGE_PROTOCOL_VERSION = 34;

/**
 * Version du protocole qui introduit la pause d'une tâche (#422) : `task.pause` et `task.resume` ne sont
 * acceptées, et leurs événements émis, que si la version négociée l'atteint.
 */
export const TASK_PAUSE_PROTOCOL_VERSION = 35;

/** Délai laissé à l'app pour envoyer `app.hello` après l'ouverture de la connexion. */
export const HANDSHAKE_TIMEOUT_MS = 5_000;

/**
 * Période d'émission de `bridge.heartbeat` une fois la session authentifiée. Ici et non dans les
 * contrats : `HEARTBEAT_TIMEOUT_MS` en dérive, et le domaine ne dépend pas des contrats.
 */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/** Au-delà de ce délai sans aucun message du bridge, l'app considère la connexion morte. */
export const HEARTBEAT_TIMEOUT_MS = 3 * HEARTBEAT_INTERVAL_MS;

/**
 * Alphabet du code d'appairage court (Crockford base32 : ni I, L, O, U, pour éviter les
 * confusions de lecture). Le bridge tire chaque caractère sans biais dans cet alphabet.
 */
export const PAIRING_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Longueur du code d'appairage sous sa forme canonique (sans tiret) : 32⁶ = 2³⁰ valeurs. Le
 * terminal l'affiche coupé en deux (`K7M-4QX`) ; sur le fil, il est toujours canonique.
 */
export const PAIRING_CODE_LENGTH = 6;

/**
 * Forme canonique exigée par le bridge pour `app.pair.code` : `PAIRING_CODE_LENGTH` caractères de
 * `PAIRING_CODE_ALPHABET`, en majuscules, sans tiret ni espace. Le bridge est strict ; c'est à
 * l'app de normaliser la saisie (majuscules, tirets et espaces retirés, O → 0, I et L → 1).
 */
export const PAIRING_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{6}$/;

/** Raison d'un refus d'appairage, transmise dans `bridge.rejected`. */
export type RejectionReason =
  /** Token absent ou différent de celui généré par le bridge. */
  | "invalid_token"
  /**
   * Plages de protocole de l'app et du bridge disjointes (aucune version commune) ; le refus
   * indique la plage du bridge et le côté trop ancien.
   */
  | "protocol_mismatch"
  /** `app.hello` non reçu dans les `HANDSHAKE_TIMEOUT_MS`. */
  | "handshake_timeout"
  /**
   * Message illisible (JSON invalide, forme inattendue) ou autre commande reçue avant `app.hello`
   * / `app.pair`.
   */
  | "invalid_message"
  /** `app.pair.code` différent du code en cours (code périmé, déjà utilisé ou erroné). */
  | "invalid_code"
  /**
   * Code brûlé après trop d'échecs : aucun code n'est accepté pendant le verrouillage, même le
   * bon (anti-force brute). Un nouveau code s'affiche dans le terminal à la fin du verrouillage.
   */
  | "too_many_attempts";

/** Première version qui parle `agent.chat` (#329). */
export const AGENT_CHAT_PROTOCOL_VERSION = 33;
