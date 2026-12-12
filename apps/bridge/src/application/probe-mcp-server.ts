import { TOOL_PROBE_DEADLINE_MS } from "@open-space/shared/domain";
import {
  interpretEventStreamResponse,
  interpretFailure,
  interpretInitializeResponse,
} from "../domain/tools/probe/interpret-probe";
import { checkProbeAddress } from "../domain/tools/probe/probe-address";
import { MAX_CONCURRENT_PROBES_PER_BRIDGE, ProbeBudget } from "../domain/tools/probe/probe-budget";
import type {
  ProbeExchange,
  ProbeResult,
  ProbeStep,
  ProbeTransport,
} from "../domain/tools/probe/probe-outcome";
import { isSafeSessionId } from "../domain/tools/probe/session-id";
import { suggestServerName } from "../domain/tools/probe/server-name";
import type { Clock } from "./ports/clock";
import type { Logger } from "./ports/logger";
import type { McpAuthDiscovery } from "./ports/mcp-auth-discovery";
import { ProbeTransportError, type McpServerProbe } from "./ports/mcp-server-probe";
import type { Scheduler } from "./ports/scheduler";

export interface ProbeMcpServerDeps {
  probe: McpServerProbe;
  discovery: Pick<McpAuthDiscovery, "discoverFromChallenge">;
  clock: Clock;
  scheduler: Scheduler;
  logger: Logger;
}

interface RunningProbe {
  abort: AbortController;
}

/**
 * Sonde l'adresse d'un serveur MCP (#192) pour savoir s'il en est un et comment s'y connecter
 * (transport, OAuth, clé, rien). L'adresse est NON fiable : jugée avant toute requête. Une seule
 * requête `initialize` (jamais `notifications/initialized` ni appel d'outil), puis au besoin un GET
 * SSE ; la session éventuellement ouverte est fermée au mieux. Aucun corps, en-tête ni texte du
 * serveur ne sort : seulement l'issue, le transport et le nom neutralisé. Budget par connexion
 * (`ProbeBudget`) et pour tout le bridge.
 */
export class ProbeMcpServer {
  private readonly budgets = new Map<string, ProbeBudget>();
  private readonly running = new Map<string, RunningProbe>();

  constructor(private readonly deps: ProbeMcpServerDeps) {}

  async execute(connectionId: string, rawUrl: string): Promise<ProbeResult> {
    const address = checkProbeAddress(rawUrl);
    // Ni budget ni journal pour ces refus : une page ne doit pas pouvoir inonder le journal.
    if (!address.ok) return { outcome: address.outcome };

    const budget = this.budgetOf(connectionId);
    if (
      this.running.size >= MAX_CONCURRENT_PROBES_PER_BRIDGE ||
      !budget.tryStart(this.deps.clock.now())
    ) {
      return { outcome: "rate_limited" };
    }
    const abort = new AbortController();
    this.running.set(connectionId, { abort });
    const cancelDeadline = this.deps.scheduler.schedule(TOOL_PROBE_DEADLINE_MS, () =>
      abort.abort(),
    );
    try {
      return this.conclude(
        await this.interrupted(abort.signal, this.run(address.url, abort.signal)),
      );
    } finally {
      cancelDeadline();
      this.running.delete(connectionId);
      budget.finish();
    }
  }

  /** La connexion est fermée : sa sonde en cours est interrompue et son budget oublié. */
  release(connectionId: string): void {
    this.running.get(connectionId)?.abort.abort();
    this.budgets.delete(connectionId);
  }

  private budgetOf(connectionId: string): ProbeBudget {
    let budget = this.budgets.get(connectionId);
    if (!budget) {
      budget = new ProbeBudget();
      this.budgets.set(connectionId, budget);
    }
    return budget;
  }

  /** Journal : l'issue seule, jamais l'adresse ni le nom. */
  private conclude(result: ProbeResult): ProbeResult {
    this.deps.logger.info(`[outils] sonde d'adresse : ${result.outcome}`);
    return result;
  }

  /** Rend `unreachable` dès que le signal s'arrête (délai, connexion fermée), même si l'adapter l'ignore. */
  private interrupted(signal: AbortSignal, work: Promise<ProbeResult>): Promise<ProbeResult> {
    return new Promise((resolve) => {
      const stop = () => resolve({ outcome: "unreachable" });
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
      work
        .then(resolve, () => resolve({ outcome: "unreachable" }))
        .finally(() => {
          signal.removeEventListener("abort", stop);
        });
    });
  }

  private async run(url: string, signal: AbortSignal): Promise<ProbeResult> {
    try {
      return await this.attempt(url, signal);
    } catch (err) {
      if (signal.aborted) return { outcome: "unreachable" };
      if (err instanceof ProbeTransportError) return { outcome: interpretFailure(err.reason) };
      return { outcome: "unreachable" };
    }
  }

  private async attempt(url: string, signal: AbortSignal): Promise<ProbeResult> {
    const exchange = await this.deps.probe.initialize(url, signal);
    this.endSessionOf(url, exchange);
    const step = interpretInitializeResponse(exchange);
    if (step.kind !== "try_sse") return this.resultOf(step, url, undefined, signal);

    const stream = await this.deps.probe.openEventStream(url, signal);
    return this.resultOf(interpretEventStreamResponse(stream), url, "sse", signal);
  }

  /** Issue d'une étape ; `transport` : celui des essais qui l'ont conclue (connu seulement en SSE). */
  private async resultOf(
    step: ProbeStep,
    url: string,
    transport: ProbeTransport | undefined,
    signal: AbortSignal,
  ): Promise<ProbeResult> {
    const known = transport === undefined ? {} : { transport };
    switch (step.kind) {
      case "open": {
        const serverName = step.serverInfo ? suggestServerName(step.serverInfo) : undefined;
        return {
          outcome: "open",
          transport: transport ?? "http",
          ...(serverName === undefined ? {} : { serverName }),
        };
      }
      case "challenge": {
        const discovered = await this.deps.discovery
          .discoverFromChallenge(url, step.wwwAuthenticate, signal)
          .catch(() => undefined);
        // Même choix que `tool.link` : OAuth si les métadonnées sont valides, sinon une clé.
        return discovered?.kind === "oauth"
          ? { outcome: "oauth", ...known }
          : { outcome: "key_required", ...known };
      }
      case "key_required":
        return { outcome: "key_required", ...known };
      case "unreachable":
        return { outcome: "unreachable" };
      case "try_sse":
      case "not_mcp":
        return { outcome: "not_mcp" };
    }
  }

  /** Ferme au mieux la session annoncée, sans attendre ni se soucier du résultat (un 405 est permis). */
  private endSessionOf(url: string, exchange: ProbeExchange): void {
    if (exchange.status < 200 || exchange.status >= 300) return;
    if (!isSafeSessionId(exchange.sessionId)) return;
    void this.deps.probe.endSession(url, exchange.sessionId).catch(() => undefined);
  }
}
