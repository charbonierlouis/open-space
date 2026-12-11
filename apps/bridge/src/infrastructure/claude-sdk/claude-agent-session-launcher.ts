import {
  query,
  type CanUseTool,
  type McpServerConfig,
  type Options,
  type Query,
  type SdkPluginConfig,
} from "@anthropic-ai/claude-agent-sdk";
import type {
  AgentSessionLauncher,
  LaunchRequest,
  LaunchTool,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import {
  BROWSER_AGENT_TOOLS,
  BROWSER_MCP_SERVER_NAME,
  DELIVERABLE_MCP_SERVER_NAME,
} from "@open-space/shared/domain";
import { DECLARE_DELIVERABLE_TOOL_NAME } from "../../domain/sessions/deliverable-tool";
import { browserToolName } from "../../domain/browser/tool-input";
import { errorMessage } from "../../domain/errors";
import { autoApprovedTools } from "../../domain/permissions/approval-policy";
import { operatingTools, permittedTools } from "../../domain/permissions/permitted-tools";
import type { SessionMessage } from "../../domain/sessions/session-message";
import { modelOf, systemPromptAddition } from "../../domain/sessions/session-spec";
import { unavailableToolsNotice } from "../../domain/tools/session-tools";
import {
  VERDICT_INSTRUCTIONS,
  VERDICT_SERVER_NAME,
  VERDICT_TOOL_NAME,
} from "../../domain/sessions/step-verdict";
import { watchMcpStatus, type McpStatusWatchOptions } from "./mcp-status-watcher";
import { buildPreToolUseHook } from "./pre-tool-use-hook";
import { mapSdkMessage, type RateLimitState } from "./sdk-message-mapper";
import { createBrowserServer } from "./browser-server";
import { createDeliverableServer } from "./deliverable-server";
import { createVerdictServer } from "./verdict-server";

/** Signature de `query()` du SDK : injectable pour simuler le SDK dans les tests. */
export type QueryFn = (params: { prompt: string; options?: Options }) => Query;

/** Interrogation des statuts des serveurs MCP : au plus 10 essais, une seconde d'écart. */
const DEFAULT_STATUS_WATCH = { retryDelayMs: 1_000, maxAttempts: 10 };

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
}

/** Adapter du port `AgentSessionLauncher` : une session = un appel à `query()` du Claude Agent SDK. */
export class ClaudeAgentSessionLauncher implements AgentSessionLauncher {
  private readonly statusWatch: Omit<McpStatusWatchOptions, "isClosed">;
  private readonly onAuthenticationFailed: (() => void) | undefined;
  private readonly claudeExecutable: string | undefined;

  constructor(
    private readonly queryFn: QueryFn = (params) => query(params),
    options: LauncherOptions = {},
  ) {
    this.onAuthenticationFailed = options.onAuthenticationFailed;
    this.claudeExecutable = options.claudeExecutable;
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
  ): AsyncIterable<SessionMessage> {
    const abort = new AbortController();
    const forwardAbort = () => abort.abort();
    if (signal.aborted) forwardAbort();
    else signal.addEventListener("abort", forwardAbort, { once: true });

    const removeListener = () => signal.removeEventListener("abort", forwardAbort);
    let q: Query;
    try {
      q = this.queryFn({
        prompt: request.prompt,
        options: this.buildOptions(request, callbacks, abort),
      });
    } catch (err) {
      // Pas de flux à fermer : l'écouteur ne doit pas rester accroché au signal de la session.
      removeListener();
      throw err;
    }
    // Seuls les serveurs reliés de la session sont suivis (jamais le serveur de verdict).
    const toolIds = new Set(
      request.tools.filter((tool) => tool.kind !== "plugin").map((tool) => tool.id),
    );
    return stream(
      q,
      removeListener,
      (isClosed) => {
        if (toolIds.size === 0) return;
        void watchMcpStatus(q, toolIds, (states) => callbacks.reportMcpServers(states), {
          ...this.statusWatch,
          isClosed,
        });
      },
      this.onAuthenticationFailed,
    );
  }

  private buildOptions(
    { spec, cwd, stepKind, tools, unavailableTools, browser }: LaunchRequest,
    callbacks: SessionCallbacks,
    abortController: AbortController,
  ): Options {
    const model = modelOf(spec);
    const isCheck = stepKind === "check";
    // Consigne de verdict ajoutée APRÈS le prompt de l'agent, pour un contrôle seulement.
    const append =
      [
        systemPromptAddition(spec),
        unavailableToolsNotice(unavailableTools),
        isCheck ? VERDICT_INSTRUCTIONS : undefined,
      ]
        .filter((part) => part !== undefined)
        .join("\n\n") || undefined;
    // `canUseTool` n'est atteint que pour un outil que le hook a renvoyé en `ask` (jamais `allow`).
    const canUseTool: CanUseTool = async (tool, input, { signal, toolUseID, decisionReason }) => {
      // Défense en profondeur (#69) : la garde est rejouée ici ; un refus (outil interdit,
      // confinement) ne devient jamais une demande à l'utilisateur, même si le crochet a été contourné.
      const guard = await callbacks.guard({ tool, input });
      if (guard.decision === "deny") return { behavior: "deny", message: guard.reason };
      const verdict = await callbacks.askPermission(
        {
          tool,
          input,
          toolUseId: toolUseID,
          ...(typeof decisionReason === "string" ? { decisionReason } : {}),
        },
        signal,
      );
      // L'entrée ORIGINALE (non tronquée) est celle qui est exécutée.
      return verdict.behavior === "allow"
        ? { behavior: "allow", updatedInput: input }
        : { behavior: "deny", message: verdict.message };
    };
    return {
      cwd,
      abortController,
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
      // Outils exécutés sans demande : `allowedTools`, plus la lecture seule en `auto_read_only`.
      // L'outil de verdict (contrôle seulement) n'a aucun effet de bord : auto-approuvé, et lui seul.
      // Les outils du navigateur (relié) se gardent eux-mêmes : actions sensibles soumises à
      // l'utilisateur ou refusées par leur gestionnaire (le crochet les laisse passer, #120).
      ...(spec.requestableTools === undefined
        ? {}
        : {
            // Outils intégrés présentés au modèle (#69) : les outils permis, plus ceux de
            // fonctionnement. N'agit pas sur les outils MCP (`mcpServers`, `plugins`).
            tools: [
              ...permittedTools(spec.allowedTools, spec.requestableTools, spec.toolApproval),
              ...operatingTools({
                connector: tools.some((tool) => tool.kind === "stdio" || tool.kind === "remote"),
                plugin: tools.some((tool) => tool.kind === "plugin"),
              }),
            ],
          }),
      allowedTools: [
        ...autoApprovedTools(spec.allowedTools, spec.toolApproval),
        ...(browser ? BROWSER_AGENT_TOOLS.map(browserToolName) : []),
        // Déclaration d'un livrable (#124) : sans effet de bord, validée par le cœur, toutes étapes.
        DECLARE_DELIVERABLE_TOOL_NAME,
        ...(isCheck ? [VERDICT_TOOL_NAME] : []),
      ],
      ...mcpOptions(tools, {
        deliverables: createDeliverableServer(callbacks.declareDeliverable),
        ...(isCheck ? { verdict: createVerdictServer(callbacks.recordVerdict) } : {}),
        ...(browser ? { browser: createBrowserServer(callbacks.runBrowserTool) } : {}),
      }),
      // Mode fixé explicitement : omis, le SDK retomberait sur « auto » (un classifieur pourrait
      // approuver un outil hors `allowedTools`). « default » ne contourne jamais les permissions.
      permissionMode: "default",
      // Voit tous les appels d'outils : confinement au dossier de la tâche (refus), puis `ask`
      // (donc `canUseTool` / demande de permission) pour tout outil non auto-approuvé.
      hooks: { PreToolUse: [{ hooks: [buildPreToolUseHook((call) => callbacks.guard(call))] }] },
      canUseTool,
      // [] = aucun réglage de fichier (user/project/local) : un `.claude/settings.json` du dossier
      // de travail ou de l'utilisateur ne peut ni élargir les outils autorisés ni changer le mode
      // de permission. Conséquence : pas de CLAUDE.md projet chargé ; l'authentification du compte
      // Claude local (identifiants) n'en dépend pas.
      settingSources: [],
      // Rien d'autre que les serveurs ci-dessus : ni `.mcp.json` du projet, ni config utilisateur.
      strictMcpConfig: true,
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
  internal: {
    verdict?: McpServerConfig;
    browser?: McpServerConfig;
    deliverables: McpServerConfig;
  },
): Pick<Options, "mcpServers" | "mcpServersDelivery" | "plugins"> {
  const servers: Record<string, McpServerConfig> = {};
  const plugins: SdkPluginConfig[] = [];
  for (const tool of tools) {
    if (
      tool.id === VERDICT_SERVER_NAME ||
      tool.id === BROWSER_MCP_SERVER_NAME ||
      tool.id === DELIVERABLE_MCP_SERVER_NAME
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
  if (internal.verdict) servers[VERDICT_SERVER_NAME] = internal.verdict;
  if (internal.browser) servers[BROWSER_MCP_SERVER_NAME] = internal.browser;
  servers[DELIVERABLE_MCP_SERVER_NAME] = internal.deliverables;
  return {
    ...(Object.keys(servers).length > 0
      ? { mcpServers: servers, mcpServersDelivery: "initialize" as const }
      : {}),
    ...(plugins.length > 0 ? { plugins } : {}),
  };
}

/** Flux des messages du domaine ; la requête est fermée à la fin du flux ou quand on le quitte. */
async function* stream(
  q: Query,
  cleanup: () => void,
  onInit: (isClosed: () => boolean) => void,
  onAuthenticationFailed?: () => void,
): AsyncGenerator<SessionMessage> {
  let closed = false;
  const rateLimits: RateLimitState = {};
  try {
    for await (const message of q) {
      // Les serveurs MCP sont lancés par le moteur : leur état est lisible une fois la session initialisée.
      if (message.type === "system" && message.subtype === "init") onInit(() => closed);
      if (message.type === "assistant" && message.error === "authentication_failed") {
        onAuthenticationFailed?.();
      }
      yield* mapSdkMessage(message, rateLimits);
    }
  } catch (err) {
    yield { kind: "failed", reason: "execution_error", message: errorMessage(err) };
  } finally {
    closed = true;
    try {
      q.close();
    } catch {
      // Fermeture au mieux : le sous-processus peut déjà être terminé.
    }
    cleanup();
  }
}
