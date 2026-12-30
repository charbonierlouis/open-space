import type { Id, StepKind } from "@open-space/shared/domain";
import type { QuestionAsking } from "../../domain/sessions/agent-question";
import type { DeliverableDeclaration, VerdictRecording } from "../../domain/sessions/agent-session";
import type { McpServerRef } from "../../domain/connectors/mcp-server-source";
import type { PermissionVerdict } from "../../domain/permissions/permission-request";
import type { ToolDecision } from "../../domain/permissions/tool-guard";
import type { SessionMessage } from "../../domain/sessions/session-message";
import type { SessionSpec } from "../../domain/sessions/session-spec";
import type { McpConnectionStatus, ToolLinkReport } from "../../domain/tools/link-status";

/** Appel d'outil soumis à la garde ou à l'utilisateur. */
export interface ToolCall {
  tool: string;
  input: unknown;
  /** Serveur MCP de l'outil tel que le moteur le rapporte (`mcp_server`) ; absent hors outils MCP. */
  mcpServer?: McpServerRef;
}

/** Appel d'outil à soumettre à l'utilisateur. */
export interface PermissionAsk {
  tool: string;
  /** Entrée intégrale de l'outil. */
  input: Record<string, unknown>;
  toolUseId: string;
  /** Serveur MCP de l'outil, vu par le crochet du même appel (même `toolUseId`), s'il l'a été. */
  mcpServer?: McpServerRef;
  /** Raison donnée par le moteur d'agent, si présente. */
  decisionReason?: string;
}

/**
 * Outil relié à charger dans la session (déjà autorisé localement pour son empreinte exacte). Le
 * nom du serveur MCP est l'identifiant de l'outil (`mcp__<id>__<outil>`). Les identifiants du
 * coffre (`env`, `headers`) ne servent qu'à lancer ou joindre le serveur : jamais publiés.
 */
export type LaunchTool =
  /** Commande locale : `command` est un chemin ABSOLU, lancé sans shell avec ces arguments. */
  | {
      kind: "stdio";
      id: string;
      command: string;
      args: readonly string[];
      env?: Record<string, string>;
    }
  | {
      kind: "remote";
      id: string;
      transport: "http" | "sse";
      url: string;
      headers?: Record<string, string>;
    }
  /** Plugin local : chemin réel, déjà confiné au dossier des plugins. */
  | { kind: "plugin"; id: string; path: string };

/** État d'un serveur MCP chargé, tel que le rapporte le moteur après le démarrage. */
export interface McpServerState {
  /** Nom du serveur dans la session (= identifiant de l'outil). */
  name: string;
  status: McpConnectionStatus;
  /** Provenance de la définition du serveur (`user`, `claudeai`, `plugin`, `sdk`, `project`…, #290). */
  source?: string | undefined;
  /** Noms (sans préfixe) des outils annotés « lecture seule » par le serveur. */
  readOnlyTools: readonly string[];
  /** Empreinte de la configuration du serveur, sans secret (#296) ; absente : jamais autorisé automatiquement. */
  fingerprint?: string | undefined;
}

/**
 * Résultat d'un outil du navigateur (#120), rendu à l'agent : du texte (et une image pour
 * `screenshot`), ou une erreur qu'il peut lire et corriger.
 */
export type BrowserToolResult =
  | { ok: true; text: string; image?: { data: string; mediaType: string } }
  | { ok: false; message: string };

/**
 * Résultat d'un outil d'organisation (#212), rendu à l'agent : du texte, ou une erreur d'outil
 * explicite qu'il peut lire et dont il tient compte (il poursuit sa tâche).
 */
export type OrganisationToolResult = { ok: true; text: string } | { ok: false; message: string };

/**
 * Outils de workflows (#213), présents seulement si le contexte d'organisation portait `workflows` :
 * `list_workflows` (lecture), `create_workflow` et `start_workflow` (entrées NON fiables de l'agent,
 * validées par le cœur).
 */
export interface WorkflowCallbacks {
  listWorkflows(): OrganisationToolResult;
  createWorkflow(input: unknown): Promise<OrganisationToolResult>;
  startWorkflow(input: unknown): Promise<OrganisationToolResult>;
}

/**
 * Outils d'organisation d'une session qui a reçu le contexte d'organisation (#212) : `list_team`
 * (lecture du contexte) et `create_task` (entrée NON fiable de l'agent, validée par le cœur), plus
 * les outils de workflows si le contexte les portait (#213) : le moteur ne les expose pas sinon.
 */
export interface OrganisationCallbacks {
  listTeam(): OrganisationToolResult;
  createTask(input: unknown): Promise<OrganisationToolResult>;
  workflows?: WorkflowCallbacks;
}

/** Ce que le cœur décide pendant l'exécution d'une session. */
export interface SessionCallbacks {
  /** Garde : voit TOUS les appels d'outils (confinement, interdits, auto-approbation). */
  guard(call: ToolCall): Promise<ToolDecision>;
  /** Demande à l'utilisateur ; ne jamais auto-approuver. `signal` : annulation par le moteur. */
  askPermission(ask: PermissionAsk, signal: AbortSignal): Promise<PermissionVerdict>;
  /**
   * Outil de verdict (étape `check`) : entrée NON fiable de l'agent, validée par le domaine. Le
   * dernier verdict valide est gardé ; un refus porte un message à renvoyer à l'agent.
   */
  recordVerdict(input: unknown): VerdictRecording;
  /**
   * Outil de déclaration d'un livrable (#124) : entrée NON fiable de l'agent, validée tout de suite
   * (fichier régulier existant, dans le projet, non sensible). Un refus porte un message à renvoyer
   * à l'agent.
   */
  declareDeliverable(input: unknown): DeliverableDeclaration;
  /**
   * États des serveurs MCP de la session, rapportés par le moteur après le démarrage : le cœur en
   * tire les pannes (`tool.status`) et les outils annotés lecture seule.
   */
  reportMcpServers(states: readonly McpServerState[]): void;
  /**
   * Outil du navigateur (#120) : `tool` est le nom court (`navigate`, `click`…), `input` l'entrée NON
   * fiable de l'agent. Le cœur classe l'action au moment d'agir (demande d'accord, refus), la
   * journalise et l'exécute ; hors navigateur de la session, le résultat est une erreur.
   */
  runBrowserTool(call: ToolCall): Promise<BrowserToolResult>;
  /**
   * Outils d'organisation (#212) : présents seulement si `task.assign` portait le contexte
   * d'organisation ; le moteur ne charge alors leur serveur MCP, et jamais sans.
   */
  organisation?: OrganisationCallbacks;
  /** L'échange avec le modèle a commencé : la conversation peut désormais être reprise (#422). */
  conversationStarted?(conversationId: Id): void;
  /**
   * Outil `ask_user` (#326) : entrée NON fiable de l'agent. Acceptée, elle TERMINE la session ; un
   * refus porte un message à renvoyer à l'agent. Absent si l'app ne sait pas traiter une question : le
   * moteur ne charge alors pas l'outil.
   */
  askUser?(input: unknown): QuestionAsking;
}

/** Skill de l'espace de travail à fournir à la session (#209) : nom et dossier réel déjà confiné. */
export interface LaunchSkill {
  name: string;
  directory: string;
}

export interface LaunchRequest {
  spec: SessionSpec;
  prompt: string;
  /** Sorte d'étape : seul un contrôle (`check`) dispose de l'outil de verdict. */
  stepKind: StepKind;
  /** Dossier de travail réel (déjà résolu et confiné à la racine). */
  cwd: string;
  /** Outils reliés à charger (aucun autre : le moteur ne lit pas d'autre configuration MCP). */
  tools: readonly LaunchTool[];
  /** Outils demandés mais non chargés : l'agent en est informé par son prompt système. */
  unavailableTools: readonly ToolLinkReport[];
  /**
   * Le navigateur piloté (#120) est relié : le moteur charge le serveur MCP des outils du
   * navigateur (`navigate`, `click`, `type`, `snapshot`, `screenshot`) et les auto-approuve (ils se
   * gardent eux-mêmes).
   */
  browser: boolean;
  /**
   * Skills de l'espace de travail à fournir (#209), hors celles sur « Jamais » : le moteur les
   * COPIE dans un plugin local synthétique supprimé à la fin de la session. Absent ou vide : aucun
   * plugin, la session est celle d'avant.
   */
  skills?: readonly LaunchSkill[];
  /** Consigne ajoutée au prompt système pour les skills citées par `/nom` dans le prompt (#209). */
  skillNotice?: string;
  /** Conversation à reprendre (#422) ; absente : conversation neuve. */
  resume?: Id;
}

/** Session lancée : le flux de ses messages, et une entrée pour lui parler pendant qu'elle travaille. */
export interface LaunchedSession extends AsyncIterable<SessionMessage> {
  /**
   * Ajoute un message de l'utilisateur (#420) : l'agent le lit entre deux actions, sans être
   * interrompu, ce qu'annonce `message_read`. Le résultat final n'est rendu qu'une fois tous les
   * messages traités. `false` : la session a rendu son résultat final ou est fermée, rien n'est transmis.
   */
  send(messageId: Id, text: string): boolean;
  /**
   * Interrompt le moteur au mieux (#422) : l'action en cours est coupée et la conversation reste
   * enregistrée, donc reprenable. Le flux rend alors un échec ou se termine. Ne lève jamais.
   */
  interrupt(): void;
}

/**
 * Démarre une session d'agent et en relaie les messages. Le flux se termine après le résultat
 * final (ou une erreur, sous forme de `SessionFailed`) ; le consommateur peut le quitter plus tôt
 * (la session est alors fermée). `signal` interrompt la session.
 */
export interface AgentSessionLauncher {
  launch(request: LaunchRequest, callbacks: SessionCallbacks, signal: AbortSignal): LaunchedSession;
}
