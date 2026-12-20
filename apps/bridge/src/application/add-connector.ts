import type { ClaudeConnectorAddFailureReason } from "@open-space/shared/domain";
import {
  validateConnectorDraft,
  serverConfigurationOf,
} from "../domain/connectors/connector-draft";
import { describeAddConnector } from "../domain/connectors/connector-prompts";
import type { ListConnectors } from "./list-connectors";
import { ClaudeMcpCliError, type ClaudeMcpCli } from "./ports/claude-mcp-cli";
import type { LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type { ProgramResolver } from "./ports/program-resolver";

/** Demandes d'ajout en attente d'une réponse locale (celle qui est affichée comprise). */
export const MAX_PENDING_CONNECTOR_REQUESTS = 5;

export interface AddConnectorRequest {
  requestId: string;
  /** Brouillon NON fiable (`connector.add`) : revalidé ici. */
  draft: unknown;
  /** Origine (déjà vérifiée) de la page qui demande, affichée dans l'accord local. */
  origin: string;
}

export type ConnectorAddResult =
  | { type: "connector.added"; requestId: string; name: string }
  | { type: "connector.add_failed"; requestId: string; reason: ClaudeConnectorAddFailureReason };

type Outcome = { ok: true; name: string } | { ok: false; reason: ClaudeConnectorAddFailureReason };

export interface AddConnectorDeps {
  list: Pick<ListConnectors, "execute" | "find">;
  cli: ClaudeMcpCli;
  /** Accord LOCAL (terminal ou fenêtre de la coque) : jamais la page. */
  consent: LocalConsent;
  resolver: ProgramResolver;
  logger: Logger;
}

/**
 * Ajout d'un connecteur à Claude Code (`connector.add`, D4) : la page DEMANDE, seul l'utilisateur
 * ACCORDE, sur l'ordinateur. Le brouillon est revalidé, le programme résolu dans le `PATH`, le nom
 * confronté à la dernière liste, puis l'accord local affiche la commande ou l'adresse COMPLÈTE et
 * laisse saisir, masqués, des en-têtes ou des variables ; la configuration passe ensuite à
 * `claude mcp add-json` par l'entrée standard (jamais par les arguments, les journaux ou le
 * protocole). Une demande identique pendant l'invite partage la réponse ; la file est bornée. Ne
 * rejette jamais : chaque échec est une raison énumérée.
 */
export class AddConnector {
  private readonly pending = new Map<string, Promise<Outcome>>();
  private readonly controller = new AbortController();

  constructor(private readonly deps: AddConnectorDeps) {}

  async execute({ requestId, draft, origin }: AddConnectorRequest): Promise<ConnectorAddResult> {
    const outcome = await this.run(draft, origin);
    return outcome.ok
      ? { type: "connector.added", requestId, name: outcome.name }
      : { type: "connector.add_failed", requestId, reason: outcome.reason };
  }

  /** Arrêt du bridge : l'invite affichée et celles en file sont refusées. */
  abort(): void {
    this.controller.abort();
  }

  private async run(raw: unknown, origin: string): Promise<Outcome> {
    const validation = validateConnectorDraft(raw);
    if (!validation.ok) return { ok: false, reason: "invalid_connector" };
    const { draft } = validation;
    let resolvedProgram: string | undefined;
    if (draft.transport === "stdio") {
      const resolved = this.deps.resolver.resolve(draft.program);
      if (resolved === null) return { ok: false, reason: "invalid_connector" };
      resolvedProgram = resolved;
    }
    // Liste connue avant de juger « déjà présent » (lecture seulement si aucune liste valide).
    await this.deps.list.execute();
    if (this.deps.list.find(draft.name) !== undefined) {
      return { ok: false, reason: "already_exists" };
    }
    const key = JSON.stringify(draft);
    const shared = this.pending.get(key);
    if (shared) return shared;
    if (!this.deps.consent.interactive) return { ok: false, reason: "no_local_approval" };
    if (this.pending.size >= MAX_PENDING_CONNECTOR_REQUESTS) return { ok: false, reason: "failed" };
    const started = this.approveAndAdd(draft, origin, resolvedProgram).finally(() => {
      this.pending.delete(key);
    });
    this.pending.set(key, started);
    return started;
  }

  private async approveAndAdd(
    draft: Extract<ReturnType<typeof validateConnectorDraft>, { ok: true }>["draft"],
    origin: string,
    resolvedProgram: string | undefined,
  ): Promise<Outcome> {
    const { consent, cli, list, logger } = this.deps;
    let decision;
    try {
      decision = await consent.ask(
        describeAddConnector({
          origin,
          draft,
          ...(resolvedProgram === undefined ? {} : { resolvedProgram }),
        }),
        this.controller.signal,
      );
    } catch (error) {
      // La cause (terminal fermé…) est journalisée ; jamais dans la réponse.
      logger.error(
        `[connecteurs] ajout : la demande locale a échoué (${error instanceof Error ? error.name : "erreur"})`,
      );
      return { ok: false, reason: "failed" };
    }
    if (!decision.approved) {
      return { ok: false, reason: decision.reason === "timeout" ? "timeout" : "declined" };
    }
    const credential = decision.credential;
    try {
      await cli.add(draft.name, serverConfigurationOf(draft, credential), this.controller.signal);
    } catch (error) {
      if (error instanceof ClaudeMcpCliError) return { ok: false, reason: error.reason };
      // Jamais le message : il pourrait citer la configuration (secrets saisis compris).
      logger.info(
        `[connecteurs] ajout : échec inattendu (${error instanceof Error ? error.name : "erreur"})`,
      );
      return { ok: false, reason: "failed" };
    }
    await list.execute({ refresh: true });
    return { ok: true, name: draft.name };
  }
}
