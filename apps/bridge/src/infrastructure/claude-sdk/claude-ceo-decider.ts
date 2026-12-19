import { query, type Query } from "@anthropic-ai/claude-agent-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CeoAnswer, CeoDecider } from "../../application/ports/ceo-decider";
import type { CeoRequest } from "../../domain/ceo/ceo-request";
import { ClaudeNotSignedInError, isNotSignedInText } from "../../domain/sessions/not-signed-in";
import type { QueryFn } from "./claude-agent-session-launcher";
import { buildCeoOptions, buildCeoPrompt } from "./ceo-session-options";
import { usageOf } from "./result-usage";
import { resultErrorDetail } from "./sdk-message-mapper";

/** JSON strict d'un texte (éventuellement entouré d'un bloc de code) ; `undefined` sinon. */
function parseJsonText(text: string): unknown {
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(text.trim());
  try {
    return JSON.parse(fenced ? fenced[1]! : text.trim());
  } catch {
    return undefined;
  }
}

/**
 * Adapter du port `CeoDecider` : une décision = un appel à `query()` du Claude Agent SDK, dans une
 * session SANS AUCUN outil (voir `buildCeoOptions`) qui répond en sortie structurée. La réponse
 * vient de `structured_output` ; à défaut, du texte final lu comme un JSON strict. Dans les deux
 * cas elle reste non fiable : le cas d'usage la valide.
 *
 * Dossier de travail : le SDK en exige un ; on lui donne un dossier temporaire vide et neutre,
 * créé pour la décision puis supprimé, pour que la session ne voie ni un projet ni le dossier de
 * lancement du bridge.
 */
export class ClaudeCeoDecider implements CeoDecider {
  constructor(
    private readonly queryFn: QueryFn = (params) => query(params),
    /** `claudeExecutable` : binaire Claude à lancer (#81) ; absent, celui du SDK. */
    private readonly options: { claudeExecutable?: string } = {},
  ) {}

  async decide(request: CeoRequest, signal: AbortSignal): Promise<CeoAnswer> {
    const cwd = await mkdtemp(join(tmpdir(), "open-space-ceo-"));
    const abort = new AbortController();
    const forwardAbort = () => abort.abort();
    if (signal.aborted) forwardAbort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
    let q: Query | undefined;
    try {
      q = this.queryFn({
        prompt: buildCeoPrompt(request),
        options: {
          ...buildCeoOptions({ model: request.model, cwd, abortController: abort }),
          ...(this.options.claudeExecutable === undefined
            ? {}
            : { pathToClaudeCodeExecutable: this.options.claudeExecutable }),
        },
      });
      for await (const message of q) {
        if (message.type !== "result") continue;
        if (message.subtype !== "success" || message.is_error) {
          if (isNotSignedInText(resultErrorDetail(message))) throw new ClaudeNotSignedInError();
          throw new Error(`la session du CEO a échoué (${message.subtype})`);
        }
        const usage = usageOf(message);
        const raw =
          message.structured_output !== undefined
            ? message.structured_output
            : parseJsonText(message.result);
        return { raw, ...(usage ? { usage } : {}) };
      }
      throw new Error("la session du CEO s'est terminée sans résultat");
    } finally {
      signal.removeEventListener("abort", forwardAbort);
      try {
        q?.close();
      } catch {
        // Fermeture au mieux : le sous-processus peut déjà être terminé.
      }
      await rm(cwd, { recursive: true, force: true });
    }
  }
}
