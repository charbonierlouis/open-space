import type { McpServerConfiguration } from "../domain/connectors/connector-draft";
import { describeImportDesktopConnector } from "../domain/connectors/connector-prompts";
import {
  windowsScriptLaunchOf,
  type DesktopLaunch,
} from "../domain/connectors/desktop/assess-desktop-connector";
import type { DesktopDeclaration } from "../domain/connectors/desktop/parse-desktop-config";
import type { DesktopEntryRefusal, DiscoverDesktopConnectors } from "./discover-desktop-connectors";
import { MAX_PENDING_CONNECTOR_REQUESTS } from "./add-connector";
import type { ListConnectors } from "./list-connectors";
import { ClaudeMcpCliError, type ClaudeMcpCli } from "./ports/claude-mcp-cli";
import type { LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type { ProgramResolver } from "./ports/program-resolver";

/** Pourquoi un import n'a pas eu lieu. */
export type DesktopImportFailureReason =
  | DesktopEntryRefusal
  | "program_not_found"
  | "no_local_approval"
  | "declined"
  | "timeout"
  | "binary_not_found"
  | "failed";

export interface ImportDesktopConnectorRequest {
  requestId: string;
  /** Identifiant opaque (NON fiable) d'une entrée de la dernière découverte. */
  entryId: string;
  /** Origine (déjà vérifiée) de la page qui demande, affichée dans l'accord local. */
  origin: string;
}

export type DesktopImportResult =
  | { type: "connector.imported"; requestId: string; name: string }
  | {
      type: "connector.import_failed";
      requestId: string;
      reason: DesktopImportFailureReason;
    };

type Outcome = { ok: true; name: string } | { ok: false; reason: DesktopImportFailureReason };

export interface ImportDesktopConnectorDeps {
  discover: Pick<DiscoverDesktopConnectors, "resolve">;
  list: Pick<ListConnectors, "execute">;
  cli: ClaudeMcpCli;
  /** Accord LOCAL (terminal ou fenêtre de la coque) : jamais la page. */
  consent: LocalConsent;
  resolver: ProgramResolver;
  logger: Logger;
  /** Interpréteur de commandes Windows (`%ComSpec%`), repli si `cmd` n'est pas dans le `PATH`. */
  comSpec?: string;
}

/** Ce qui sera lancé : chemins résolus, et script cible d'un `.cmd` / `.bat`. */
interface ResolvedLaunch {
  command: string;
  args: string[];
  script?: string;
  /** Arguments du serveur (hors `/c` et script) : montrés dans l'accord local seulement. */
  serverArgs: string[];
}

type LaunchResolution =
  | { ok: true; launch: ResolvedLaunch }
  | { ok: false; reason: "program_not_found" | "not_importable" };

const SCRIPT_WINDOWS = /\.(?:cmd|bat)$/i;

/**
 * Import d'un serveur de Claude Desktop dans Claude Code (#357) : la page DEMANDE (identifiant d'une
 * entrée découverte), seul l'utilisateur ACCORDE, sur l'ordinateur. L'entrée est relue et revérifiée
 * (modifiée depuis la découverte, elle est refusée), le programme résolu dans le `PATH` (un `.cmd` est
 * lancé par `cmd /c`), l'accord local montre commande ou adresse et les NOMS des variables (jamais
 * leurs valeurs ni les arguments), puis la configuration passe à `claude mcp add-json` par l'entrée
 * standard et la liste est relue. Aucune valeur secrète ne sort : ni résultat, ni accord, ni journal.
 * Une demande identique pendant l'invite partage la réponse. Ne rejette jamais : chaque échec est une
 * raison énumérée.
 */
export class ImportDesktopConnector {
  private readonly pending = new Map<string, Promise<Outcome>>();
  private readonly controller = new AbortController();

  constructor(private readonly deps: ImportDesktopConnectorDeps) {}

  async execute({
    requestId,
    entryId,
    origin,
  }: ImportDesktopConnectorRequest): Promise<DesktopImportResult> {
    const outcome = await this.run(entryId, origin);
    return outcome.ok
      ? { type: "connector.imported", requestId, name: outcome.name }
      : { type: "connector.import_failed", requestId, reason: outcome.reason };
  }

  /** Arrêt du bridge : l'invite affichée et celles en file sont refusées. */
  abort(): void {
    this.controller.abort();
  }

  private run(entryId: string, origin: string): Promise<Outcome> {
    // Même origine ET même entrée : deux origines ne partagent pas un accord.
    const key = `${origin}\u0000${entryId}`;
    const shared = this.pending.get(key);
    if (shared) return shared;
    if (this.pending.size >= MAX_PENDING_CONNECTOR_REQUESTS) {
      return Promise.resolve({ ok: false, reason: "failed" });
    }
    const started = this.prepareAndImport(entryId, origin).finally(() => {
      this.pending.delete(key);
    });
    this.pending.set(key, started);
    return started;
  }

  private async prepareAndImport(entryId: string, origin: string): Promise<Outcome> {
    const { consent } = this.deps;
    const resolved = await this.deps.discover.resolve(entryId);
    if (!resolved.ok) return { ok: false, reason: resolved.reason };
    const { declaration, assessment } = resolved;
    let launch: ResolvedLaunch | undefined;
    if (assessment.transport === "stdio" && assessment.launch !== undefined) {
      const resolution = this.resolveLaunch(assessment.launch);
      if (!resolution.ok) return resolution;
      launch = resolution.launch;
    }
    if (!consent.interactive) return { ok: false, reason: "no_local_approval" };
    // Déjà jugée par l'évaluation (`invalid_url`) : https ou hôte local, sans caractère de contrôle.
    const originalUrl = typeof declaration.url === "string" ? declaration.url : undefined;
    const configuration = configurationOf(declaration, assessment.transport, launch, originalUrl);
    if (configuration === undefined) return { ok: false, reason: "not_importable" };
    let decision;
    try {
      decision = await consent.ask(
        describeImportDesktopConnector({
          origin,
          originalName: declaration.name,
          name: assessment.proposedName,
          transport: assessment.transport,
          ...(launch === undefined
            ? {}
            : {
                program: launch.command,
                args: launch.serverArgs,
                ...(launch.script === undefined ? {} : { script: launch.script }),
              }),
          ...(assessment.url === undefined ? {} : { address: assessment.url }),
          // Adresse d'origine différente de l'adresse nettoyée : reprise telle quelle, non affichée.
          fullAddressKept:
            assessment.url !== undefined &&
            originalUrl !== undefined &&
            originalUrl !== assessment.url,
          environmentNames: Object.keys(declaration.env),
          headerNames: Object.keys(declaration.headers),
        }),
        this.controller.signal,
      );
    } catch (error) {
      // La cause (terminal fermé…) est journalisée par son nom ; jamais dans la réponse.
      this.deps.logger.error(
        `[connecteurs] import : la demande locale a échoué (${error instanceof Error ? error.name : "erreur"})`,
      );
      return { ok: false, reason: "failed" };
    }
    if (!decision.approved) {
      return { ok: false, reason: decision.reason === "timeout" ? "timeout" : "declined" };
    }
    try {
      await this.deps.cli.add(assessment.proposedName, configuration, this.controller.signal);
    } catch (error) {
      if (error instanceof ClaudeMcpCliError) return { ok: false, reason: error.reason };
      // Jamais le message : il pourrait citer la configuration (secrets compris).
      this.deps.logger.info(
        `[connecteurs] import : échec inattendu (${error instanceof Error ? error.name : "erreur"})`,
      );
      return { ok: false, reason: "failed" };
    }
    await this.deps.list.execute({ refresh: true });
    return { ok: true, name: assessment.proposedName };
  }

  /** `cmd` : dans le `PATH`, sinon `%ComSpec%`. */
  private resolveCmd(): string | null {
    const { resolver, comSpec } = this.deps;
    const found = resolver.resolve("cmd");
    if (found !== null) return found;
    return comSpec !== undefined && resolver.isExecutableFile(comSpec) ? comSpec : null;
  }

  /** Programme résolu ; un `.cmd` / `.bat` (dont un nom nu résolu en `.cmd`) est lancé par `cmd /c`. */
  private resolveLaunch(launch: DesktopLaunch): LaunchResolution {
    const { resolver } = this.deps;
    const wrapScript = (script: string, args: readonly string[]): LaunchResolution => {
      const wrapped = windowsScriptLaunchOf(script, args);
      if (wrapped === undefined) return { ok: false, reason: "not_importable" };
      const cmd = this.resolveCmd();
      if (cmd === null) return { ok: false, reason: "program_not_found" };
      return {
        ok: true,
        launch: { command: cmd, args: wrapped.args, script, serverArgs: [...args] },
      };
    };
    if (launch.script !== undefined) {
      // `cmd /c <script> <args>` : la cible (nom nu ou chemin) est résolue, les arguments sont repris.
      const args = launch.args.slice(2);
      const script =
        launch.script.kind === "absolute"
          ? resolver.isExecutableFile(launch.script.command)
            ? launch.script.command
            : null
          : resolver.resolve(launch.script.command);
      return script === null
        ? { ok: false, reason: "program_not_found" }
        : wrapScript(script, args);
    }
    if (launch.kind === "absolute") {
      if (!resolver.isExecutableFile(launch.command))
        return { ok: false, reason: "program_not_found" };
      return {
        ok: true,
        launch: { command: launch.command, args: launch.args, serverArgs: [...launch.args] },
      };
    }
    const resolved = resolver.resolve(launch.command);
    if (resolved === null) return { ok: false, reason: "program_not_found" };
    if (SCRIPT_WINDOWS.test(resolved)) return wrapScript(resolved, launch.args);
    return {
      ok: true,
      launch: { command: resolved, args: launch.args, serverArgs: [...launch.args] },
    };
  }
}

/**
 * Configuration à passer à `claude mcp add-json` : variables, en-têtes et adresse D'ORIGINE repris du
 * fichier (l'adresse nettoyée ne sert qu'à l'affichage et au WebSocket ; elle perdrait le jeton).
 * Elle ne sort pas de l'ordinateur (entrée standard de la CLI).
 */
function configurationOf(
  declaration: DesktopDeclaration,
  transport: "stdio" | "http" | "sse",
  launch: ResolvedLaunch | undefined,
  url: string | undefined,
): McpServerConfiguration | undefined {
  if (transport === "stdio") {
    if (launch === undefined) return undefined;
    const hasEnv = Object.keys(declaration.env).length > 0;
    return {
      type: "stdio",
      command: launch.command,
      args: [...launch.args],
      ...(hasEnv ? { env: { ...declaration.env } } : {}),
    };
  }
  if (url === undefined) return undefined;
  const hasHeaders = Object.keys(declaration.headers).length > 0;
  return { type: transport, url, ...(hasHeaders ? { headers: { ...declaration.headers } } : {}) };
}
