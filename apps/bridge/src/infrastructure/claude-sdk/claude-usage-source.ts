import { startup } from "@anthropic-ai/claude-agent-sdk";
import type { ClaudeUsageSource, UsageReading } from "../../application/ports/claude-usage-source";
import type { LimitReading } from "../../domain/usage/claude-usage";
import { signInOf } from "../../domain/sessions/claude-sign-in";
import { defaultRemoveDir, withIdleQuery, type RemoveDirFn, type StartupFn } from "./idle-query";

/** Fenêtres de l'API `/usage`, et la limite du domaine à laquelle chacune répond. */
const WINDOWS = [
  ["five_hour", "five_hour"],
  ["seven_day", "seven_day"],
  ["seven_day_opus", "seven_day_scoped"],
  ["seven_day_sonnet", "seven_day_scoped"],
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Une fenêtre de l'API (pourcentage 0–100, date ISO) en lecture du domaine (fraction, secondes). */
function readWindow(limit: LimitReading["limit"], raw: unknown): LimitReading | undefined {
  if (!isRecord(raw)) return undefined;
  const { utilization, resets_at: resetsAt } = raw;
  const reading: LimitReading = { limit };
  if (typeof utilization === "number" && Number.isFinite(utilization)) {
    reading.utilization = utilization / 100;
  }
  if (typeof resetsAt === "string") {
    const ms = Date.parse(resetsAt);
    if (Number.isFinite(ms)) reading.resetsAt = ms / 1000;
  }
  return reading.utilization === undefined && reading.resetsAt === undefined ? undefined : reading;
}

/**
 * Adapter du port `ClaudeUsageSource` : `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`
 * d'un `Query` sans prompt (aucun tour de modèle, donc aucune consommation). API expérimentale du
 * SDK : toute réponse inattendue rejette, jamais d'utilisation inventée. `unavailable` quand
 * l'identification est une clé d'API ou un fournisseur externe ; la méthode d'identification elle-même n'en sort pas.
 */
export class ClaudeUsageApiSource implements ClaudeUsageSource {
  constructor(
    private readonly startupFn: StartupFn = (params) => startup(params),
    private readonly removeDir: RemoveDirFn = defaultRemoveDir,
    private readonly options: { claudeExecutable?: string } = {},
  ) {}

  read(signal?: AbortSignal): Promise<UsageReading> {
    return withIdleQuery(
      {
        startupFn: this.startupFn,
        removeDir: this.removeDir,
        claudeExecutable: this.options.claudeExecutable,
      },
      async (query) => {
        const { account } = await query.initializationResult();
        const signIn = signInOf({
          ...(account.tokenSource ? { tokenSource: account.tokenSource } : {}),
          ...(account.apiKeySource ? { apiKeySource: account.apiKeySource } : {}),
          ...(account.apiProvider ? { apiProvider: account.apiProvider } : {}),
          ...(account.subscriptionType ? { subscriptionType: account.subscriptionType } : {}),
          hasEmail: !!account.email,
          hasOrganization: !!account.organization,
        });
        if (signIn === "api_key" || signIn === "external") return { kind: "unavailable" };
        if (signIn === "signed_out") throw new Error("non connecté");
        const response: unknown =
          await query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
            skipBehaviors: true,
          });
        return toReading(response);
      },
      signal,
    );
  }
}

function toReading(response: unknown): UsageReading {
  if (!isRecord(response) || typeof response.rate_limits_available !== "boolean") {
    throw new Error("réponse inattendue");
  }
  // Abonnement sans accès aux limites (jeton `setup-token`, portée de profil absente) : rien appris,
  // surtout pas « indisponible » (l'identification a déjà tranché).
  if (!response.rate_limits_available) throw new Error("limites non disponibles");
  if (!isRecord(response.rate_limits)) throw new Error("réponse inattendue");
  const readings: LimitReading[] = [];
  for (const [name, limit] of WINDOWS) {
    const reading = readWindow(limit, response.rate_limits[name]);
    if (reading) readings.push(reading);
  }
  return { kind: "readings", readings };
}
