import type { ChatWithAgent } from "../../application/chat-with-agent";
import type { AgentChatEvent } from "../../domain/agent-chat/events";
import { supportsAgentChat } from "../../domain/agent-chat/protocol-support";
import { toAgentChatBridgeEvent } from "./agent-chat-mapper";
import type { AgentChatCommand } from "./agent-chat-parser";
import type { ClaudeSignInStatus } from "@open-space/shared/contracts";
import {
  PROTOCOL_VERSION,
  REACT_COMPONENT_PROTOCOL_VERSION,
  TOOL_DISCOVERY_SOURCES,
} from "@open-space/shared/domain";
import type { AddConnector } from "../../application/add-connector";
import type { ListConnectors } from "../../application/list-connectors";
import type { LoginConnector } from "../../application/login-connector";
import type { RemoveConnector } from "../../application/remove-connector";
import type { DiscoverDesktopConnectors } from "../../application/discover-desktop-connectors";
import type { ImportDesktopConnector } from "../../application/import-desktop-connector";
import type { TrustConnector } from "../../application/trust-connector";
import {
  supportsClaudeConnectors,
  supportsClaudeDesktopImport,
  supportsConnectorTrust,
} from "../../domain/connectors/protocol-support";
import type { CheckClaudeSignIn, ClaudeSignInCheck } from "../../application/check-claude-sign-in";
import {
  MAX_BROWSER_WATCHES_PER_CONNECTION,
  MAX_PERMISSION_MESSAGE_LENGTH,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import type { AgentActionDesk } from "../../application/agent-action-desk";
import type { AssignTask } from "../../application/assign-task";
import type { PauseTask } from "../../application/pause-task";
import type { ResumeTask } from "../../application/resume-task";
import type { SendTaskMessage } from "../../application/send-task-message";
import type { Logger } from "../../application/ports/logger";
import type { ChatWithCeo } from "../../application/chat-with-ceo";
import type { DecideCeo } from "../../application/decide-ceo";
import type { DiscoverInstalledTools } from "../../application/discover-installed-tools";
import { supportsAgentActions } from "../../domain/organisation/protocol-support";
import { supportsCeoChat } from "../../domain/ceo/chat/protocol-support";
import { supportsToolDiscovery } from "../../domain/tools/discovery/protocol-support";
import { supportsAgentQuestions } from "../../domain/sessions/agent-question";
import { supportsTaskPause } from "../../domain/sessions/task-pause";
import { supportsTaskMessages } from "../../domain/sessions/task-message";
import { supportsClaudeLogin } from "../../domain/sessions/claude-login-support";
import type { StartClaudeLogin } from "../../application/start-claude-login";
import type { CheckModels } from "../../application/check-models";
import type { CheckTools } from "../../application/check-tools";
import type { DeliverableRequest, ReadDeliverable } from "../../application/read-deliverable";
import type { RevealDeliverable } from "../../application/reveal-deliverable";
import type { InterruptAgent } from "../../application/interrupt-agent";
import type { LinkTool } from "../../application/link-tool";
import type { ListProjects } from "../../application/list-projects";
import type { RespondToPermission } from "../../application/respond-to-permission";
import type { StopBrowser } from "../../application/stop-browser";
import type { ResumeBrowser, TakeOverBrowser } from "../../application/take-over-browser";
import type { UnwatchBrowser, WatchBrowser } from "../../application/watch-browser";
import { neutralizeControlCharacters } from "../../domain/text/neutralize";
import { supportsBridgeUpdate } from "../../domain/update/update-policy";
import type { UpdateBridge } from "../../application/update-bridge";
import type { CeoChatEvent } from "../../domain/ceo/chat/events";
import type { BrowserAction, ParseResult, ParsedCommand } from "./command-parser";
import { toCeoChatBridgeEvent } from "./ceo-chat-mapper";
import { toClaudeDesktopDiscovered } from "./claude-desktop-mapper";
import { toToolsDiscovered } from "./discovery-mapper";
import { toBridgeEvent } from "./event-mapper";
import { truncate } from "./truncate";

/** Longueur au-delà de laquelle une valeur reçue est coupée dans le journal. */
const MAX_LOGGED_VALUE_LENGTH = 100;

/** Valeur non fiable reçue du site, sûre dans une ligne de journal : une seule ligne, courte. */
const loggable = (value: string): string =>
  // Coupée avant (coût borné) et après : neutraliser allonge le texte.
  truncate(
    neutralizeControlCharacters(value.slice(0, MAX_LOGGED_VALUE_LENGTH)),
    MAX_LOGGED_VALUE_LENGTH,
  ).value;

/** Une ligne par refus (#463) : le motif et la tâche, jamais le contenu de la commande. */
const refusalLine = (refusal: Extract<ParseResult, { ok: false }>): string => {
  const task = refusal.taskId ? ` (tâche ${loggable(refusal.taskId)})` : "";
  return `[ws] commande refusée${task} : ${neutralizeControlCharacters(refusal.error)}`;
};

export interface CommandDispatcherDeps {
  /** Journal du bridge : une ligne par commande invalide (#463). */
  logger: Pick<Logger, "info">;
  assignTask: Pick<AssignTask, "execute">;
  interruptAgent: Pick<InterruptAgent, "execute">;
  /** Message à un agent en tâche (#420). */
  sendTaskMessage: Pick<SendTaskMessage, "execute">;
  /** Pause et reprise d'une tâche (#422). */
  pauseTask: Pick<PauseTask, "execute">;
  resumeTask: Pick<ResumeTask, "execute">;
  respondToPermission: Pick<RespondToPermission, "execute">;
  /** Réponses des onglets aux actions d'organisation des agents (#212). */
  agentActions: Pick<AgentActionDesk, "answer">;
  listProjects: Pick<ListProjects, "execute">;
  decideCeo: Pick<DecideCeo, "execute" | "reject">;
  /** Discussion avec le CEO (#126) : une réponse à la fois par connexion, à l'émetteur seul. */
  chatWithCeo: Pick<ChatWithCeo, "execute" | "reject" | "cancel">;
  chatWithAgent: Pick<ChatWithAgent, "execute" | "reject" | "cancel">;
  linkTool: Pick<LinkTool, "execute">;
  checkTools: Pick<CheckTools, "execute">;
  /** Connecteurs et plugins déjà installés dans Claude (#148). */
  discoverTools: Pick<DiscoverInstalledTools, "execute">;
  /** Connecteurs Claude Code (#290) : liste, ajout, connexion, retrait. Réponses à l'émetteur seul. */
  listConnectors: Pick<ListConnectors, "execute">;
  addConnector: Pick<AddConnector, "execute">;
  loginConnector: Pick<LoginConnector, "execute">;
  removeConnector: Pick<RemoveConnector, "execute">;
  trustConnector: Pick<TrustConnector, "execute">;
  /** Import des connecteurs de Claude Desktop (#358, v29) : réponses à l'émetteur seul. */
  discoverClaudeDesktop: Pick<DiscoverDesktopConnectors, "execute">;
  importDesktopConnector: Pick<ImportDesktopConnector, "execute">;
  /** Modèles accessibles au compte (#125). */
  checkModels: Pick<CheckModels, "execute">;
  checkClaudeSignIn: Pick<CheckClaudeSignIn, "execute">;
  /** Connexion à Claude depuis le site (#216) : ouvre un terminal sur l'ordinateur. */
  startClaudeLogin: Pick<StartClaudeLogin, "execute">;
  /** Navigateur piloté (#120). */
  watchBrowser: Pick<WatchBrowser, "execute">;
  unwatchBrowser: Pick<UnwatchBrowser, "execute">;
  stopBrowser: Pick<StopBrowser, "execute">;
  takeOverBrowser: Pick<TakeOverBrowser, "execute">;
  resumeBrowser: Pick<ResumeBrowser, "execute">;
  /** Livrables (#124) : lecture par morceaux et « Voir dans le dossier ». */
  readDeliverable: Pick<ReadDeliverable, "execute">;
  revealDeliverable: Pick<RevealDeliverable, "execute">;
  /** Mise à jour de l'assistant (#155). */
  updateBridge: Pick<UpdateBridge, "execute">;
}

/** Ce que l'on sait de la connexion qui envoie la commande. */
export interface ConnectionContext {
  /** Origine de la page, déjà vérifiée à l'établissement de la connexion. */
  origin: string;
  /** Identifiant de la connexion (spectateurs du navigateur : regarder vaut pour une connexion). */
  connectionId: string;
  /**
   * Se résout quand le tampon d'envoi de la connexion est assez vidé pour un morceau de plus
   * (contre-pression de `deliverable.read`) ; absent : immédiat.
   */
  drained?: () => Promise<void>;
  /**
   * Version du protocole négociée pour cette connexion : une commande introduite après elle est
   * refusée comme inconnue. Absente : la dernière version.
   */
  protocolVersion?: number;
}

/**
 * Aiguille les commandes d'une connexion authentifiée vers les cas d'usage. Les erreurs
 * adressées à l'émetteur seul (commande invalide, demande inconnue) passent par `reply`.
 */
export class CommandDispatcher {
  /** Découverte Claude Desktop en cours, par connexion (#358) : une seconde demande partage la lecture. */
  private readonly desktopDiscoveries = new Map<string, Promise<BridgeEvent>>();

  constructor(private readonly deps: CommandDispatcherDeps) {}

  /** La connexion est fermée : sa découverte en cours est oubliée. */
  release(connectionId: string): void {
    this.desktopDiscoveries.delete(connectionId);
  }

  dispatch(
    parsed: ParseResult,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext = { origin: "origine inconnue", connectionId: "connexion inconnue" },
  ): void {
    if (!parsed.ok) {
      this.deps.logger.info(refusalLine(parsed));
      reply({
        type: "error",
        message: `commande invalide : ${parsed.error}`,
        ...(parsed.taskId ? { taskId: parsed.taskId } : {}),
        ...(parsed.requestId ? { requestId: parsed.requestId } : {}),
      });
      return;
    }
    const command = parsed.command;
    switch (command.kind) {
      case "hello":
      case "pair":
        reply({ type: "error", message: "déjà authentifié" });
        return;
      case "update":
        if (!supportsBridgeUpdate(context.protocolVersion ?? PROTOCOL_VERSION)) {
          // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
          reply({
            type: "error",
            message: "type de commande inconnu",
            requestId: command.requestId,
          });
          return;
        }
        // Asynchrone (téléchargement) ; les états ne vont qu'à l'émetteur. Ne rejette jamais.
        void this.deps.updateBridge.execute(command.force, (status) =>
          reply({ type: "bridge.update_status", requestId: command.requestId, ...status }),
        );
        return;
      case "listProjects": {
        // Instantané adressé à l'émetteur seul : uniquement des noms.
        const { names, truncated } = this.deps.listProjects.execute();
        reply({ type: "projects.listed", projects: names.map((name) => ({ name })), truncated });
        return;
      }
      case "decideCeo":
        // Asynchrone (jusqu'à CEO_DECISION_TIMEOUT_MS) : les issues passent par les événements.
        void this.deps.decideCeo.execute(command.request);
        return;
      case "decideCeoInvalid":
        this.deps.decideCeo.reject(command.requestId, command.taskId, command.message);
        return;
      case "chatWithAgent":
      case "chatWithAgentInvalid":
      case "cancelAgentChat":
        this.dispatchAgentChat(command, reply, context);
        return;
      case "chatWithCeo":
      case "chatWithCeoInvalid":
      case "cancelCeoChat":
        this.dispatchCeoChat(command, reply, context);
        return;
      case "assign":
        // Question à l'utilisateur (#326) : offerte seulement si cette connexion sait la recevoir.
        this.deps.assignTask.execute({
          ...command.command,
          canAskUser: supportsAgentQuestions(context.protocolVersion ?? PROTOCOL_VERSION),
        });
        return;
      case "interrupt":
        this.deps.interruptAgent.execute(command.agentId);
        return;
      case "taskMessage": {
        const { taskId, messageId } = command.command;
        if (!supportsTaskMessages(context.protocolVersion ?? PROTOCOL_VERSION)) {
          // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
          reply({
            type: "error",
            message: "type de commande inconnu",
            taskId,
            requestId: messageId,
          });
          return;
        }
        // Transmis : annoncé à toutes les connexions. Refusé ou déjà reçu : répondu à l'émetteur seul.
        const answer = this.deps.sendTaskMessage.execute(command.command);
        if (answer) reply(toBridgeEvent(answer));
        return;
      }
      case "pauseTask":
      case "resumeTask": {
        const version = context.protocolVersion ?? PROTOCOL_VERSION;
        if (!supportsTaskPause(version)) {
          // Un pair de cette version ne les connaît pas : même réponse qu'à une commande inconnue.
          reply({
            type: "error",
            message: "type de commande inconnu",
            taskId: command.command.taskId,
          });
          return;
        }
        // Succès : annoncé à toutes les connexions. Refus, ou déjà en pause : à l'émetteur seul.
        const answer =
          command.kind === "pauseTask"
            ? this.deps.pauseTask.execute(command.command)
            : this.deps.resumeTask.execute({
                ...command.command,
                canAskUser: supportsAgentQuestions(version),
              });
        if (answer) reply(toBridgeEvent(answer));
        return;
      }
      case "linkTool":
        // Une DEMANDE : l'accord se donne dans le terminal du bridge, jamais ici.
        this.deps.linkTool.execute(command.tool, context.origin, {
          ...(context.protocolVersion === undefined
            ? {}
            : { protocolVersion: context.protocolVersion }),
        });
        return;
      case "checkTools":
        reply({ type: "tools.checked", tools: this.deps.checkTools.execute(command.tools) });
        return;
      case "discoverTools":
        if (!supportsToolDiscovery(context.protocolVersion ?? PROTOCOL_VERSION)) {
          // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
          reply({ type: "error", message: "type de commande inconnu" });
          return;
        }
        // Asynchrone (lecture des fichiers) ; jamais d'`error` : chaque source a son état. Réponse à
        // l'émetteur seul, sans secret ni chemin.
        void this.deps.discoverTools
          .execute(context.connectionId)
          .then((outcome) => reply(toToolsDiscovered(outcome)))
          .catch(() =>
            reply(
              toToolsDiscovered({
                sources: TOOL_DISCOVERY_SOURCES.map((source) => ({ source, state: "unreadable" })),
                entries: [],
                truncated: false,
              }),
            ),
          );
        return;
      case "listConnectors":
      case "addConnector":
      case "loginConnector":
      case "removeConnector":
      case "trustConnector":
        this.dispatchConnectors(command, reply, context);
        return;
      case "discoverClaudeDesktop":
      case "importDesktopConnector":
        this.dispatchClaudeDesktop(command, reply, context);
        return;
      case "checkModels":
        // Asynchrone (interroge la CLI) ; ne rejette jamais : tout échec donne `unknown`. Réponse à
        // l'émetteur seul, sans nom d'affichage ni identifiant de version.
        void this.deps.checkModels
          .execute()
          .then((models) => reply({ type: "models.checked", models }))
          .catch(() => reply({ type: "models.checked", models: { status: "unknown" } }));
        return;
      case "checkClaudeSignIn":
        // Asynchrone (lit le compte via la CLI) ; réponse à l'émetteur seul. La méthode
        // d'identification (abonnement, clé d'API, fournisseur) ne quitte pas le bridge.
        void this.deps.checkClaudeSignIn
          .execute()
          .then((check) => reply({ type: "claude.checked", signIn: toSignInStatus(check) }))
          .catch(() => reply({ type: "claude.checked", signIn: "unknown" }));
        return;
      case "startClaudeLogin":
        if (!supportsClaudeLogin(context.protocolVersion ?? PROTOCOL_VERSION)) {
          // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
          reply({ type: "error", message: "type de commande inconnu" });
          return;
        }
        // Asynchrone ; réponse à l'émetteur seul, sans chemin ni texte d'erreur système.
        void this.deps.startClaudeLogin
          .execute()
          .then(reply)
          .catch(() => reply({ type: "claude.login_failed", reason: "no_terminal" }));
        return;
      case "deliverableRead":
        // Réponses (morceaux, échec) à l'émetteur seul, au rythme de sa connexion.
        this.deps.readDeliverable.execute(
          context.connectionId,
          withNegotiatedMode(command.request, context.protocolVersion),
          {
            send: (event) => reply(toBridgeEvent(event)),
            drained: context.drained ?? (() => Promise.resolve()),
          },
        );
        return;
      case "deliverableReveal":
        this.deps.revealDeliverable.execute(context.connectionId, command.request, (event) =>
          reply(toBridgeEvent(event)),
        );
        return;
      case "browser":
        this.dispatchBrowser(command.action, command.agentId, reply, context);
        return;
      case "agentActionResult": {
        if (!supportsAgentActions(context.protocolVersion ?? PROTOCOL_VERSION)) {
          // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
          reply({
            type: "error",
            message: "type de commande inconnu",
            requestId: command.requestId,
          });
          return;
        }
        const answer = this.deps.agentActions.answer(
          context.connectionId,
          command.requestId,
          command.outcome,
          context.protocolVersion ?? PROTOCOL_VERSION,
        );
        // Connexion plus ancienne que l'action (#213) : elle ne l'a jamais reçue, sa réponse est refusée.
        if (answer === "unsupported") {
          reply({
            type: "error",
            message:
              "commande invalide : agent.action_result : version du protocole insuffisante pour cette demande",
            requestId: command.requestId,
          });
          return;
        }
        // Inconnue ou déjà résolue : ignorée sans erreur (plusieurs onglets répondent). Une issue
        // d'une autre sorte que la demande est refusée ; la demande reste en attente.
        if (answer === "invalid") {
          reply({
            type: "error",
            message:
              "commande invalide : agent.action_result : résultat d'une autre sorte que la demande",
            requestId: command.requestId,
          });
        }
        return;
      }
      case "respond": {
        // Raison de refus : texte libre non fiable transmis à l'agent, coupé (limite de transport).
        const message = command.message
          ? truncate(command.message, MAX_PERMISSION_MESSAGE_LENGTH).value
          : undefined;
        // Inconnue ou déjà résolue : erreur à l'émetteur.
        if (
          !this.deps.respondToPermission.execute(
            command.requestId,
            command.allow,
            message,
            command.alwaysAllow === true,
          )
        ) {
          reply({
            type: "error",
            message: "demande de permission inconnue ou déjà résolue",
            requestId: command.requestId,
          });
        }
        return;
      }
    }
  }

  /**
   * Connecteurs Claude Code (#290), protocole v27. Asynchrone : chaque réponse n'est adressée qu'à
   * l'émetteur ; un cas d'usage qui rejette (jamais attendu) donne un échec énuméré, jamais son message.
   */
  private dispatchConnectors(
    command: Extract<
      ParsedCommand,
      {
        kind:
          | "listConnectors"
          | "addConnector"
          | "loginConnector"
          | "removeConnector"
          | "trustConnector";
      }
    >,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext,
  ): void {
    const requestId =
      command.kind === "addConnector" || command.kind === "removeConnector"
        ? command.requestId
        : undefined;
    if (!supportsClaudeConnectors(context.protocolVersion ?? PROTOCOL_VERSION)) {
      // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
      reply({
        type: "error",
        message: "type de commande inconnu",
        ...(requestId === undefined ? {} : { requestId }),
      });
      return;
    }
    if (
      command.kind === "trustConnector" &&
      !supportsConnectorTrust(context.protocolVersion ?? PROTOCOL_VERSION)
    ) {
      // v28 (#297) : un site v27 ne connaît pas `connector.trust`, même réponse qu'à une commande inconnue.
      reply({ type: "error", message: "type de commande inconnu" });
      return;
    }
    switch (command.kind) {
      case "listConnectors":
        void this.deps.listConnectors
          .execute({ refresh: command.refresh })
          .then((listing) => reply(toBridgeEvent({ kind: "ConnectorsListed", listing })))
          .catch(() => reply({ type: "connectors.listed", state: "unavailable" }));
        return;
      case "addConnector":
        void this.deps.addConnector
          .execute({ requestId: command.requestId, draft: command.draft, origin: context.origin })
          .then(reply)
          .catch(() =>
            reply({ type: "connector.add_failed", requestId: command.requestId, reason: "failed" }),
          );
        return;
      case "loginConnector":
        void this.deps.loginConnector
          .execute(command.name)
          .then(reply)
          .catch(() =>
            reply({ type: "connector.login_failed", name: command.name, reason: "failed" }),
          );
        return;
      case "trustConnector":
        void this.deps.trustConnector
          .execute({ name: command.name, trusted: command.trusted, origin: context.origin })
          .then(reply)
          .catch(() =>
            reply({ type: "connector.trust_failed", name: command.name, reason: "failed" }),
          );
        return;
      case "removeConnector":
        void this.deps.removeConnector
          .execute({ requestId: command.requestId, name: command.name, origin: context.origin })
          .then(reply)
          .catch(() =>
            reply({
              type: "connector.remove_failed",
              requestId: command.requestId,
              reason: "failed",
            }),
          );
        return;
    }
  }

  /**
   * Import des connecteurs de Claude Desktop (#358), protocole v29. Asynchrone ; chaque réponse n'est
   * adressée qu'à l'émetteur, et un cas d'usage qui rejette (jamais attendu) donne un état ou un échec
   * énuméré, jamais son message. Version négociée < 29 : `error`, rien n'est lu ni écrit.
   */
  private dispatchClaudeDesktop(
    command: Extract<ParsedCommand, { kind: "discoverClaudeDesktop" | "importDesktopConnector" }>,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext,
  ): void {
    const requestId = command.kind === "importDesktopConnector" ? command.requestId : undefined;
    if (!supportsClaudeDesktopImport(context.protocolVersion ?? PROTOCOL_VERSION)) {
      reply({
        type: "error",
        message: "type de commande inconnu",
        ...(requestId === undefined ? {} : { requestId }),
      });
      return;
    }
    if (command.kind === "discoverClaudeDesktop") {
      // Une découverte à la fois par connexion : une rafale ne relit pas le fichier (ce qui
      // remplacerait les identifiants des autres onglets) ; chaque demandeur reçoit la même réponse.
      const { connectionId } = context;
      let pending = this.desktopDiscoveries.get(connectionId);
      if (pending === undefined) {
        const started: Promise<BridgeEvent> = this.deps.discoverClaudeDesktop
          .execute()
          .then((discovery): BridgeEvent => toClaudeDesktopDiscovered(discovery))
          .catch((): BridgeEvent => ({
            type: "connectors.claude_desktop_discovered",
            state: "unreadable",
          }))
          .finally(() => {
            if (this.desktopDiscoveries.get(connectionId) === started) {
              this.desktopDiscoveries.delete(connectionId);
            }
          });
        this.desktopDiscoveries.set(connectionId, started);
        pending = started;
      }
      void pending.then(reply);
      return;
    }
    void this.deps.importDesktopConnector
      .execute({
        requestId: command.requestId,
        entryId: command.entryId,
        origin: context.origin,
      })
      .then(reply)
      .catch(() =>
        reply({ type: "connector.import_failed", requestId: command.requestId, reason: "failed" }),
      );
  }

  /**
   * Discussion avec le CEO (#126), protocole v17. Asynchrone (jusqu'à CEO_CHAT_TIMEOUT_MS) : les
   * issues passent par les événements, adressés à l'émetteur seul (jamais diffusés).
   */
  private dispatchCeoChat(
    command: Extract<
      ParsedCommand,
      { kind: "chatWithCeo" | "chatWithCeoInvalid" | "cancelCeoChat" }
    >,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext,
  ): void {
    const requestId =
      command.kind === "chatWithCeo" ? command.request.requestId : command.requestId;
    if (!supportsCeoChat(context.protocolVersion ?? PROTOCOL_VERSION)) {
      // Un pair de cette version ne la connaît pas : même réponse qu'à une commande inconnue.
      reply({ type: "error", message: "type de commande inconnu", requestId });
      return;
    }
    const emit = (event: CeoChatEvent) => reply(toCeoChatBridgeEvent(event));
    switch (command.kind) {
      case "chatWithCeo":
        void this.deps.chatWithCeo.execute(
          context.connectionId,
          { ...command.request, protocolVersion: context.protocolVersion ?? PROTOCOL_VERSION },
          emit,
        );
        return;
      case "chatWithCeoInvalid":
        this.deps.chatWithCeo.reject(command.requestId, command.message, emit);
        return;
      case "cancelCeoChat":
        this.deps.chatWithCeo.cancel(context.connectionId, command.requestId, emit);
        return;
    }
  }

  /** Discussion avec un agent (#329) : réponses à l'émetteur seul. */
  private dispatchAgentChat(
    command: AgentChatCommand,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext,
  ): void {
    const requestId =
      command.kind === "chatWithAgent" ? command.request.requestId : command.requestId;
    if (!supportsAgentChat(context.protocolVersion ?? PROTOCOL_VERSION)) {
      reply({ type: "error", message: "type de commande inconnu", requestId });
      return;
    }
    const emit = (event: AgentChatEvent) => reply(toAgentChatBridgeEvent(event));
    switch (command.kind) {
      case "chatWithAgent":
        void this.deps.chatWithAgent.execute(context.connectionId, command.request, emit);
        return;
      case "chatWithAgentInvalid":
        this.deps.chatWithAgent.reject(command.requestId, command.message, emit);
        return;
      case "cancelAgentChat":
        this.deps.chatWithAgent.cancel(context.connectionId, command.requestId, emit);
        return;
    }
  }

  /** Commandes du navigateur piloté (#120) : l'agent visé seulement, réponses à l'émetteur seul. */
  private dispatchBrowser(
    action: BrowserAction,
    agentId: string,
    reply: (event: BridgeEvent) => void,
    context: ConnectionContext,
  ): void {
    switch (action) {
      case "watch": {
        // État puis journal : adressés à l'émetteur seul, jamais diffusés.
        const result = this.deps.watchBrowser.execute(context.connectionId, agentId, (event) =>
          reply(toBridgeEvent(event)),
        );
        if (result === "limit_reached") {
          reply({
            type: "error",
            message: `browser.watch : au plus ${MAX_BROWSER_WATCHES_PER_CONNECTION} agents regardés par connexion`,
            agentId,
          });
        }
        return;
      }
      case "unwatch":
        this.deps.unwatchBrowser.execute(context.connectionId, agentId);
        return;
      case "stop":
        // Asynchrone (fermeture du processus) : l'état `stopped` est diffusé par les événements.
        void this.deps.stopBrowser
          .execute(agentId)
          .then((stopped) => {
            if (!stopped) {
              reply({
                type: "error",
                message: "browser.stop : aucun navigateur pour cet agent",
                agentId,
              });
            }
          })
          .catch(() => {
            reply({ type: "error", message: "browser.stop : la fermeture a échoué", agentId });
          });
        return;
      case "takeover":
        // Asynchrone (ouverture de la fenêtre) : l'état `taken_over` est diffusé par les événements.
        void this.deps.takeOverBrowser
          .execute(agentId)
          .then((outcome) => {
            if (outcome === "not_active") {
              reply({
                type: "error",
                message: "browser.takeover : le navigateur de cet agent n'est pas actif",
                agentId,
              });
            } else if (outcome === "already_taken_over") {
              reply({
                type: "error",
                message: "browser.takeover : la main est déjà prise (fenêtre déjà ouverte)",
                agentId,
              });
            } else if (outcome === "failed") {
              reply({
                type: "error",
                message: "browser.takeover : la fenêtre n'a pas pu s'ouvrir sur l'ordinateur",
                agentId,
              });
            }
          })
          .catch(() => {
            reply({
              type: "error",
              message: "browser.takeover : la fenêtre n'a pas pu s'ouvrir sur l'ordinateur",
              agentId,
            });
          });
        return;
      case "resume":
        if (this.deps.resumeBrowser.execute(agentId) === "not_taken_over") {
          reply({
            type: "error",
            message:
              "browser.resume : l'agent n'a pas cédé la main (pas de prise de main en cours)",
            agentId,
          });
        }
        return;
    }
  }
}

/** Identification du domaine → statut du protocole (#163) : présent, absent ou inconnu. */
function toSignInStatus(check: ClaudeSignInCheck): ClaudeSignInStatus {
  if (check === "signed_out" || check === "unknown") return check;
  return "signed_in";
}

/**
 * La lecture compilée (#153) n'existe qu'à partir de `REACT_COMPONENT_PROTOCOL_VERSION` : demandée
 * d'une connexion négociée plus bas, elle devient une requête invalide (`invalid_request`).
 */
function withNegotiatedMode(
  request: DeliverableRequest,
  protocolVersion: number = PROTOCOL_VERSION,
): DeliverableRequest {
  return request.mode === "compiled" && protocolVersion < REACT_COMPONENT_PROTOCOL_VERSION
    ? { ...request, mode: "invalid" }
    : request;
}
