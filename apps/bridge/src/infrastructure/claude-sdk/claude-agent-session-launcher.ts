import { query, type CanUseTool, type Options, type Query } from "@anthropic-ai/claude-agent-sdk";
import type {
  AgentSessionLauncher,
  LaunchRequest,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { errorMessage } from "../../domain/errors";
import { autoApprovedTools } from "../../domain/permissions/approval-policy";
import type { SessionMessage } from "../../domain/sessions/session-message";
import { modelOf, systemPromptAddition } from "../../domain/sessions/session-spec";
import {
  VERDICT_INSTRUCTIONS,
  VERDICT_SERVER_NAME,
  VERDICT_TOOL_NAME,
} from "../../domain/sessions/step-verdict";
import { buildPreToolUseHook } from "./pre-tool-use-hook";
import { mapSdkMessage } from "./sdk-message-mapper";
import { createVerdictServer } from "./verdict-server";

/** Signature de `query()` du SDK : injectable pour simuler le SDK dans les tests. */
export type QueryFn = (params: { prompt: string; options?: Options }) => Query;

/** Adapter du port `AgentSessionLauncher` : une session = un appel à `query()` du Claude Agent SDK. */
export class ClaudeAgentSessionLauncher implements AgentSessionLauncher {
  constructor(private readonly queryFn: QueryFn = (params) => query(params)) {}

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
    return stream(q, removeListener);
  }

  private buildOptions(
    { spec, cwd, stepKind }: LaunchRequest,
    callbacks: SessionCallbacks,
    abortController: AbortController,
  ): Options {
    const model = modelOf(spec);
    const isCheck = stepKind === "check";
    // Consigne de verdict ajoutée APRÈS le prompt de l'agent, pour un contrôle seulement.
    const append =
      [systemPromptAddition(spec), isCheck ? VERDICT_INSTRUCTIONS : undefined]
        .filter((part) => part !== undefined)
        .join("\n\n") || undefined;
    // `canUseTool` n'est atteint que pour un outil que le hook a renvoyé en `ask` (jamais `allow`).
    const canUseTool: CanUseTool = async (tool, input, { signal, toolUseID, decisionReason }) => {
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
      allowedTools: [
        ...autoApprovedTools(spec.allowedTools, spec.toolApproval),
        ...(isCheck ? [VERDICT_TOOL_NAME] : []),
      ],
      ...(isCheck
        ? { mcpServers: { [VERDICT_SERVER_NAME]: createVerdictServer(callbacks.recordVerdict) } }
        : {}),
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
    };
  }
}

/** Flux des messages du domaine ; la requête est fermée à la fin du flux ou quand on le quitte. */
async function* stream(q: Query, cleanup: () => void): AsyncGenerator<SessionMessage> {
  try {
    for await (const message of q) yield* mapSdkMessage(message);
  } catch (err) {
    yield { kind: "failed", reason: "execution_error", message: errorMessage(err) };
  } finally {
    try {
      q.close();
    } catch {
      // Fermeture au mieux : le sous-processus peut déjà être terminé.
    }
    cleanup();
  }
}
