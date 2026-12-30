import {
  query,
  type CanUseTool,
  type McpServerConfig,
  type Options,
  type Query,
  type SdkPluginConfig,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type { McpServerRef } from "../../domain/connectors/mcp-server-source";
import type {
  AgentSessionLauncher,
  LaunchedSession,
  LaunchRequest,
  LaunchTool,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import {
  BROWSER_MCP_SERVER_NAME,
  DELIVERABLE_MCP_SERVER_NAME,
  ORGANISATION_MCP_SERVER_NAME,
  QUESTION_MCP_SERVER_NAME,
  WORKSPACE_SKILLS_PLUGIN_NAME,
  SKILL_TOOL_NAME,
  skillNameOfToolInput,
  operatingTools,
  permittedTools,
} from "@open-space/shared/domain";
import { errorMessage } from "../../domain/errors";
import { ASK_USER_INSTRUCTIONS } from "../../domain/sessions/agent-question";
import { isNotSignedInError, NOT_SIGNED_IN_MESSAGE } from "../../domain/sessions/not-signed-in";
import type { SessionCompleted, SessionMessage } from "../../domain/sessions/session-message";
import { followingCompletion } from "../../domain/sessions/session-completion";
import { followingTurn } from "../../domain/sessions/task-usage";
import { modelOf, systemPromptAddition } from "../../domain/sessions/session-spec";
import { unavailableToolsNotice } from "../../domain/tools/session-tools";
import { VERDICT_INSTRUCTIONS, VERDICT_SERVER_NAME } from "../../domain/sessions/step-verdict";
import { pluginIdsToNeutralize, userMcpOptions, type UserMcpSnapshot } from "./user-mcp-options";
import { watchMcpStatus, type McpStatusWatchOptions } from "./mcp-status-watcher";
import { buildPreToolUseHook } from "./pre-tool-use-hook";
import { mapSdkMessage, type RateLimitState } from "./sdk-message-mapper";
import { SessionInput } from "./session-input";
import { createBrowserServer } from "./browser-server";
import { createDeliverableServer } from "./deliverable-server";
import { createOrganisationServer } from "./organisation-server";
import { createQuestionServer } from "./question-server";
import { createVerdictServer } from "./verdict-server";
import { createWorkspaceSkillsPlugin, type WorkspaceSkillsPlugin } from "./workspace-skills-plugin";

/** Entrée d'une session : consigne seule, ou flux auquel des messages s'ajoutent (#420). */
export type SessionPrompt = string | AsyncIterable<SDKUserMessage>;

/** Signature de `query()` du SDK : injectable pour simuler le SDK dans les tests. */
export type QueryFn = (params: { prompt: SessionPrompt; options?: Options }) => Query;

/**
 * Interrogation des statuts des serveurs MCP : au plus 16 essais, une seconde d'écart, jusqu'à ce que
 * la liste soit stable depuis 3 essais (les connecteurs claude.ai arrivent 3 à 10 s après les autres).
 */
const DEFAULT_STATUS_WATCH = { retryDelayMs: 1_000, maxAttempts: 16, stableRounds: 3 };

export interface LauncherOptions {
  /** Délai entre deux interrogations des statuts MCP (ms) ; réglable pour les tests. */
  statusRetryDelayMs?: number;
  /**
   * Appelée quand le SDK signale une authentification échouée (session Claude expirée) : la coque
   * de bureau (#79) propose alors de se reconnecter.
   */
  onAuthenticationFailed?: () => void;
  /** Binaire Claude à lancer (#81) ; absent, le SDK cherche celui de son paquet de plateforme. */
  claudeExecutable?: string;
  /** Journal du lanceur (skills ignorées, nettoyage en échec…) ; absent : silencieux. */
  log?: (line: string) => void;
  /** Dossier parent des plugins de skills temporaires ; défaut : le dossier temporaire du système. */
  skillPluginsDirectory?: string;
  /**
   * Politique des réglages `user` (#290, D3), lue de façon synchrone : mode et plugins installés.
   * Absente : mode `user`, aucun plugin connu.
   */
  userMcp?: () => UserMcpSnapshot;
}

/** Adapter du port `AgentSessionLauncher` : une session = un appel à `query()` du Claude Agent SDK. */
export class ClaudeAgentSessionLauncher implements AgentSessionLauncher {
  private readonly statusWatch: Omit<McpStatusWatchOptions, "isClosed">;
  private readonly onAuthenticationFailed: (() => void) | undefined;
  private readonly claudeExecutable: string | undefined;
  private readonly log: (line: string) => void;
  private readonly skillPluginsDirectory: string | undefined;
  private readonly userMcp: () => UserMcpSnapshot;

  constructor(
    private readonly queryFn: QueryFn = (params) => query(params),
    options: LauncherOptions = {},
  ) {
    this.onAuthenticationFailed = options.onAuthenticationFailed;
    this.claudeExecutable = options.claudeExecutable;
    this.log = options.log ?? (() => {});
    this.skillPluginsDirectory = options.skillPluginsDirectory;
    this.userMcp = options.userMcp ?? (() => ({ mode: "user", plugins: [] }));
    this.statusWatch = {
      ...DEFAULT_STATUS_WATCH,
      ...(options.statusRetryDelayMs === undefined
        ? {}
        : { retryDelayMs: options.statusRetryDelayMs }),
    };
  }

  launch(
    request: LaunchRequest,
    callbacks: SessionCallbacks,
    signal: AbortSignal,
  ): LaunchedSession {
    const abort = new AbortController();
    const forwardAbort = () => abort.abort();
    if (signal.aborted) forwardAbort();
    else signal.addEventListener("abort", forwardAbort, { once: true });

    // Plugin des skills de l'espace de travail (#209) : un par session, supprimé avec elle.
    let skillsPlugin: WorkspaceSkillsPlugin | undefined;
    const removeListener = () => {
      signal.removeEventListener("abort", forwardAbort);
      // Un nettoyage en échec ne doit pas masquer l'erreur d'origine.
      try {
        skillsPlugin?.dispose();
      } catch (err) {
        this.log(`[skills] suppression du plugin impossible : ${errorMessage(err)}`);
      }
    };
    // Entrée en flux (#420) : la consigne, puis les messages de l'utilisateur pendant la tâche.
    const input = new SessionInput(request.prompt);
    let q: Query;
    try {
      const skills = request.skills ?? [];
      if (skills.length > 0) {
        skillsPlugin = createWorkspaceSkillsPlugin(
          skills,
          (name, reason) =>
            this.log(`[skills] skill « ${name} » ignorée (copie impossible) : ${reason}`),
          this.skillPluginsDirectory,
        );
      }
      q = this.queryFn({
        prompt: input,
        options: this.buildOptions(request, callbacks, abort, skillsPlugin),
      });
    } catch (err) {
      // Pas de flux à fermer : l'écouteur ne doit pas rester accroché au signal de la session.
      removeListener();
      throw err;
    }
    const messages = stream(
      q,
      input,
      removeListener,
      (isClosed) => {
        // Tous les serveurs chargés, avec leur source : le cœur décide de la confiance (#290, D2).
        void watchMcpStatus(q, (states) => callbacks.reportMcpServers(states), {
          ...this.statusWatch,
          isClosed,
        });
      },
      this.onAuthenticationFailed,
      callbacks.conversationStarted,
    );
    return Object.assign(messages, {
      send: (messageId: string, text: string) => input.send(messageId, text),
      interrupt: () => {
        // Au mieux : le moteur peut déjà être arrêté, l'appelant force l'arrêt après un délai.
        void q.interrupt().catch(() => {});
      },
    });
  }

  private buildOptions(
    {
      spec,
      cwd,
      stepKind,
      tools,
      unavailableTools,
      browser,
      skills,
      skillNotice,
      resume,
    }: LaunchRequest,
    callbacks: SessionCallbacks,
    abortController: AbortController,
    skillsPlugin?: WorkspaceSkillsPlugin,
  ): Options {
    // Seules les skills effectivement copiées sont présentées au moteur.
    const skillNames = new Set(
      (skills ?? [])
        .map((skill) => skill.name)
        .filter((n) => !skillsPlugin || skillsPlugin.copied.includes(n)),
    );
    const model = modelOf(spec);
    const userMcp = this.userMcp();
    const isCheck = stepKind === "check";
    // Consigne de verdict ajoutée APRÈS le prompt de l'agent, pour un contrôle seulement.
    const append =
      [
        systemPromptAddition(spec),
        unavailableToolsNotice(unavailableTools),
        skillNotice,
        callbacks.askUser ? ASK_USER_INSTRUCTIONS : undefined,
        isCheck ? VERDICT_INSTRUCTIONS : undefined,
      ]
        .filter((part) => part !== undefined)
        .join("\n\n") || undefined;
    // Provenance (`mcp_server`) vue par le crochet, retenue jusqu'à `canUseTool` du même appel : le
    // moteur ne la donne qu'au crochet. Retirée à la première lecture ; sans elle, la garde est fermée.
    const provenance = new Map<string, McpServerRef>();
    // `canUseTool` n'est atteint que pour un outil que le hook a renvoyé en `ask` (jamais `allow`).
    const canUseTool: CanUseTool = async (tool, input, { signal, toolUseID, decisionReason }) => {
      const mcpServer = provenance.get(toolUseID);
      provenance.delete(toolUseID);
      // Défense en profondeur (#69) : la garde est rejouée ici ; un refus (outil interdit,
      // confinement) ne devient jamais une demande à l'utilisateur, même si le crochet a été contourné.
      const guard = await callbacks.guard({
        tool,
        input,
        ...(mcpServer === undefined ? {} : { mcpServer }),
      });
      if (guard.decision === "deny") return { behavior: "deny", message: guard.reason };
      const verdict = await callbacks.askPermission(
        {
          tool,
          input,
          toolUseId: toolUseID,
          ...(mcpServer === undefined ? {} : { mcpServer }),
          ...(typeof decisionReason === "string" ? { decisionReason } : {}),
        },
        signal,
      );
      // L'entrée ORIGINALE (non tronquée) est celle qui est exécutée ; une skill de l'espace de
      // travail est appelée sous son nom qualifié par le plugin, jamais confondue avec une autre (#209).
      return verdict.behavior === "allow"
        ? { behavior: "allow", updatedInput: qualifiedSkillInput(tool, input, skillNames) }
        : { behavior: "deny", message: verdict.message };
    };
    return {
      cwd,
      abortController,
      // Reprise après une pause (#422) : même conversation, toutes les autres options recalculées.
      ...(resume === undefined ? {} : { resume }),
      ...(this.claudeExecutable === undefined
        ? {}
        : { pathToClaudeCodeExecutable: this.claudeExecutable }),
      ...(model ? { model } : {}),
      // Preset claude_code + ajout du prompt de l'agent : garde le prompt système d'origine de
      // Claude Code (qui décrit les outils et leur bon usage) tout en donnant son rôle à l'agent.
      // Un prompt personnalisé remplacerait tout et dégraderait l'usage des outils.
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        ...(append === undefined ? {} : { append }),
      },
      ...(spec.requestableTools === undefined
        ? {}
        : {
            // Outils intégrés présentés au modèle (#69) : les outils permis, plus ceux de
            // fonctionnement. N'agit pas sur les outils MCP (`mcpServers`, `plugins`).
            tools: [
              ...permittedTools(spec.allowedTools, spec.requestableTools, spec.toolApproval),
              ...operatingTools({
                // Tout agent a tous les connecteurs Claude Code (#290) : les outils MCP sont présentés.
                connector: true,
                plugin: tools.some((tool) => tool.kind === "plugin") || skillNames.size > 0,
              }),
            ],
          }),
      // Aucun `allowedTools` : les règles d'autorisation du moteur (verrou `allowManagedPermissionRulesOnly`)
      // ne comptent pas. Toute auto-approbation vient de NOTRE garde (outils de l'agent, lecture seule
      // en `auto_read_only`, livrable, verdict, organisation, navigateur qui se garde lui-même) : le
      // crochet `PreToolUse` la voit en premier, `canUseTool` rend `allow` quand elle dit « sans demande ».
      ...mcpOptions(tools, skillsPlugin, {
        deliverables: createDeliverableServer(callbacks.declareDeliverable),
        ...(isCheck ? { verdict: createVerdictServer(callbacks.recordVerdict) } : {}),
        ...(browser ? { browser: createBrowserServer(callbacks.runBrowserTool) } : {}),
        ...(callbacks.organisation
          ? { organisation: createOrganisationServer(callbacks.organisation) }
          : {}),
        ...(callbacks.askUser ? { questions: createQuestionServer(callbacks.askUser) } : {}),
      }),
      // `permissionMode: "default"` est fixé par `userMcpOptions` (omis, le SDK retomberait sur « auto »).
      // Voit tous les appels d'outils : confinement au dossier de la tâche (refus), puis `ask`
      // (donc `canUseTool` / demande de permission) pour tout outil non auto-approuvé.
      hooks: {
        PreToolUse: [
          {
            hooks: [
              buildPreToolUseHook(
                (call) => callbacks.guard(call),
                (toolUseId, server) => provenance.set(toolUseId, server),
              ),
            ],
          },
        ],
      },
      canUseTool,
      // D3 (#290) : seuls les réglages `user` sont lus, pour voir les serveurs MCP de `~/.claude.json`
      // (les connecteurs du compte claude.ai sont vus dans tous les cas). Garde-fous : mode fixé,
      // verrous gérés (crochets non gérés et règles de permission de l'utilisateur sans effet), plugins
      // activés par l'utilisateur coupés (seuls ceux reliés à l'agent chargent, par `plugins`), aucun
      // réglage `project`/`local`. Si la politique gérée de la machine écarte ces verrous : session
      // isolée (`settingSources: []`, `strictMcpConfig`), connecteurs claude.ai seulement.
      ...userMcpOptions(
        userMcp.mode,
        pluginIdsToNeutralize(
          userMcp.plugins,
          tools.flatMap((tool) => (tool.kind === "plugin" ? [tool.path] : [])),
          tools.flatMap((tool) => (tool.kind === "plugin" ? [tool.id] : [])),
        ),
      ),
    };
  }
}

/**
 * Serveurs MCP et plugins des outils reliés (déjà autorisés localement pour leur empreinte exacte).
 * Commande locale : chemin absolu et arguments déjà découpés, lancés sans shell. Le serveur de
 * verdict (`open_space`), celui du navigateur (`open_space_browser`) et celui des livrables (`open_space_deliverables`) ne peuvent pas être masqués :
 * un outil de ce nom (impossible : les identifiants ne contiennent pas de `_`) est ignoré. Livraison par `initialize` : `env` et
 * `headers` (secrets du coffre) restent hors de la ligne de commande du processus Claude Code.
 */
function mcpOptions(
  tools: readonly LaunchTool[],
  skillsPlugin: WorkspaceSkillsPlugin | undefined,
  internal: {
    verdict?: McpServerConfig;
    browser?: McpServerConfig;
    organisation?: McpServerConfig;
    questions?: McpServerConfig;
    deliverables: McpServerConfig;
  },
): Pick<Options, "mcpServers" | "mcpServersDelivery" | "plugins"> {
  const servers: Record<string, McpServerConfig> = {};
  const plugins: SdkPluginConfig[] = [];
  for (const tool of tools) {
    if (
      tool.id === VERDICT_SERVER_NAME ||
      tool.id === BROWSER_MCP_SERVER_NAME ||
      tool.id === DELIVERABLE_MCP_SERVER_NAME ||
      // Nom réservé au serveur d'organisation (#212) : un connecteur ne le prend pas.
      tool.id === ORGANISATION_MCP_SERVER_NAME ||
      // Nom réservé au serveur des questions (#326).
      tool.id === QUESTION_MCP_SERVER_NAME ||
      // Nom réservé au plugin des skills de l'espace de travail (#209) : un plugin relié ne le prend pas.
      tool.id === WORKSPACE_SKILLS_PLUGIN_NAME
    ) {
      continue;
    }
    switch (tool.kind) {
      case "stdio":
        servers[tool.id] = {
          command: tool.command,
          args: [...tool.args],
          ...(tool.env ? { env: { ...tool.env } } : {}),
        };
        break;
      case "remote":
        servers[tool.id] = {
          type: tool.transport,
          url: tool.url,
          ...(tool.headers ? { headers: { ...tool.headers } } : {}),
        };
        break;
      case "plugin":
        plugins.push({ type: "local", path: tool.path });
        break;
    }
  }
  // Skills de l'espace de travail (#209) : plugin local synthétique, sans découverte de serveurs MCP.
  if (skillsPlugin) {
    plugins.push({ type: "local", path: skillsPlugin.path, skipMcpDiscovery: true });
  }
  if (internal.verdict) servers[VERDICT_SERVER_NAME] = internal.verdict;
  if (internal.browser) servers[BROWSER_MCP_SERVER_NAME] = internal.browser;
  if (internal.organisation) servers[ORGANISATION_MCP_SERVER_NAME] = internal.organisation;
  if (internal.questions) servers[QUESTION_MCP_SERVER_NAME] = internal.questions;
  servers[DELIVERABLE_MCP_SERVER_NAME] = internal.deliverables;
  return {
    ...(Object.keys(servers).length > 0
      ? { mcpServers: servers, mcpServersDelivery: "initialize" as const }
      : {}),
    ...(plugins.length > 0 ? { plugins } : {}),
  };
}

/**
 * Entrée de `Skill` rendue au moteur : pour une skill de la session, `skill` est qualifié par le
 * plugin (`open-space-workspace:<nom>`), pour qu'une skill intégrée de même nom ne la remplace pas.
 * Toute autre entrée est inchangée.
 */
function qualifiedSkillInput(
  tool: string,
  input: Record<string, unknown>,
  sessionSkills: ReadonlySet<string>,
): Record<string, unknown> {
  if (tool !== SKILL_TOOL_NAME) return input;
  const name = skillNameOfToolInput(input);
  if (name === undefined || !sessionSkills.has(name)) return input;
  return { ...input, skill: `${WORKSPACE_SKILLS_PLUGIN_NAME}:${name}` };
}

/**
 * Flux des messages du domaine ; la requête est fermée à la fin du flux ou quand on le quitte.
 *
 * Résultat final (#420) : un résultat rendu alors qu'un message de l'utilisateur n'est pas encore lu
 * n'est pas la fin de la tâche ; il est retenu, et le tour qui lit le message donne le suivant.
 */
async function* stream(
  q: Query,
  input: SessionInput,
  cleanup: () => void,
  onInit: (isClosed: () => boolean) => void,
  onAuthenticationFailed?: () => void,
  onConversation?: (id: string) => void,
): AsyncGenerator<SessionMessage> {
  let closed = false;
  const rateLimits: RateLimitState = {};
  // Le SDK a signalé un refus d'authentification : l'échec qui suit en vient (#216).
  let authenticationFailed = false;
  let held: SessionCompleted | undefined;
  let conversationKnown = false;
  try {
    for await (const message of q) {
      // Les serveurs MCP sont lancés par le moteur : leur état est lisible une fois la session initialisée.
      if (message.type === "system" && message.subtype === "init") onInit(() => closed);
      // Une première réponse prouve que la conversation est enregistrée, donc reprenable (#422).
      if (message.type === "assistant" && !conversationKnown && message.session_id) {
        conversationKnown = true;
        onConversation?.(message.session_id);
      }
      if (message.type === "assistant" && message.error === "authentication_failed") {
        authenticationFailed = true;
        onAuthenticationFailed?.();
      }
      const settled = input.observe(message);
      if (settled?.read) yield { kind: "message_read", messageId: settled.messageId };
      // Dernier message en attente écarté par le moteur : aucun autre tour ne viendra.
      if (settled && !settled.read && held && !input.hasUnread) {
        input.close();
        yield held;
        return;
      }
      for (const mapped of mapSdkMessage(message, rateLimits)) {
        if (mapped.kind === "completed") {
          held = followingCompletion(held, mapped);
          // Sans suivi de lecture, fermer l'entrée laisse le moteur traiter la file puis se terminer.
          if (!input.hasUnread || !input.readingTracked) input.close();
          if (input.hasUnread) continue;
          yield held;
          return;
        }
        if (mapped.kind !== "failed") {
          yield mapped;
          continue;
        }
        // Un échec termine la tâche, même si un message attend encore.
        input.close();
        const failed =
          authenticationFailed && mapped.reason === "execution_error"
            ? { ...mapped, reason: "not_signed_in" as const, message: NOT_SIGNED_IN_MESSAGE }
            : mapped;
        // Les tours déjà réussis ont été consommés : ils restent comptés (#420).
        const usage =
          held && mapped.usage
            ? followingTurn(held.usage, mapped.usage)
            : (mapped.usage ?? held?.usage);
        yield usage ? { ...failed, usage } : failed;
        return;
      }
    }
    if (held) yield held;
  } catch (err) {
    const failed: SessionMessage =
      isNotSignedInError(err) || authenticationFailed
        ? { kind: "failed", reason: "not_signed_in", message: NOT_SIGNED_IN_MESSAGE }
        : { kind: "failed", reason: "execution_error", message: errorMessage(err) };
    yield held ? { ...failed, usage: held.usage } : failed;
  } finally {
    closed = true;
    input.close();
    try {
      q.close();
    } catch {
      // Fermeture au mieux : le sous-processus peut déjà être terminé.
    }
    cleanup();
  }
}
