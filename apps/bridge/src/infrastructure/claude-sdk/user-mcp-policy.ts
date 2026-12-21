import { resolveSettings, type ResolvedSettings } from "@anthropic-ai/claude-agent-sdk";
import {
  MANAGED_LOCKS,
  type InstalledPluginRef,
  type UserMcpMode,
  type UserMcpSnapshot,
  type UserMcpState,
} from "./user-mcp-options";

/** Registre des plugins installés lu par le bridge (identifiants et dossiers, jamais le contenu). */
export type InstalledPluginsRead =
  { state: "ok"; value: readonly InstalledPluginRef[] } | { state: "absent" } | { state: string };

export interface UserMcpPolicyDeps {
  /** Lecture des réglages effectifs, niveau géré compris (`resolveSettings` du SDK). */
  resolveSettings?: (options: {
    settingSources: ["user"];
    managedSettings: typeof MANAGED_LOCKS;
  }) => Promise<ResolvedSettings>;
  installedPlugins: () => Promise<InstalledPluginsRead>;
  log: (line: string) => void;
  now?: () => number;
  /** Durée de validité d'une lecture. */
  ttlMs?: number;
  /** Délai maximal d'une lecture : au-delà, isolé (le démarrage du bridge n'attend pas indéfiniment). */
  readTimeoutMs?: number;
}

/** La politique gérée de la machine peut changer : relue au plus toutes les 5 minutes. */
export const USER_MCP_POLICY_TTL_MS = 5 * 60_000;

/**
 * Les verrous gérés demandés (`MANAGED_LOCKS`) sont-ils réellement en vigueur ? Un niveau géré par
 * l'administrateur (serveur, MDM, fichier) écarte par défaut ce que le bridge fournit
 * (`parentSettingsBehavior: "first-wins"`) : sans nos verrous, les crochets et les règles de
 * permission de l'utilisateur s'appliqueraient. La réponse vient de la lecture des réglages effectifs
 * du SDK, jamais d'une supposition ; une politique qui n'a pas pu être entièrement lue, ou un SDK qui
 * n'en dit rien, vaut « non » (fermé par défaut).
 */
function locksInForce(resolved: ResolvedSettings): boolean {
  if (resolved.machinePolicy?.didNotLoad !== false) return false;
  const effective = resolved.effective as Record<string, unknown>;
  return (
    effective.allowManagedHooksOnly === true && effective.allowManagedPermissionRulesOnly === true
  );
}

/** Délai maximal d'une lecture de la politique (reg.exe, MDM… peuvent être lents). */
export const USER_MCP_POLICY_READ_TIMEOUT_MS = 10_000;

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "erreur");

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("délai dépassé")), ms);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("erreur"));
      },
    );
  });
}

/**
 * Politique des sessions qui lisent les serveurs MCP de l'utilisateur (#290, D3) : mode `user` si nos
 * verrous gérés sont en vigueur et si les plugins installés (à couper) sont connus, sinon `isolated`.
 * Les sessions lisent un instantané synchrone (isolé tant que rien n'a été lu) ; la lecture se fait au
 * démarrage du bridge puis avant chaque lecture de la liste, au plus une fois par `ttlMs`.
 */
export class UserMcpPolicy implements UserMcpState {
  private current: UserMcpSnapshot = { mode: "isolated", plugins: [] };
  private readAt: number | undefined;
  private reading: Promise<void> | undefined;
  private announced: UserMcpMode | undefined;

  constructor(private readonly deps: UserMcpPolicyDeps) {}

  snapshot(): UserMcpSnapshot {
    return this.current;
  }

  /** Relit si la dernière lecture est absente ou plus vieille que le délai. */
  async ensureFresh(): Promise<void> {
    const now = (this.deps.now ?? Date.now)();
    const ttl = this.deps.ttlMs ?? USER_MCP_POLICY_TTL_MS;
    if (this.readAt !== undefined && now - this.readAt < ttl) return;
    await this.refresh();
  }

  /** Relit la politique ; les demandes simultanées partagent une seule lecture. Ne rejette jamais. */
  refresh(): Promise<void> {
    this.reading ??= this.read().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  private async read(): Promise<void> {
    const { log } = this.deps;
    const resolve = this.deps.resolveSettings ?? ((options) => resolveSettings(options));
    let mode: UserMcpMode = "isolated";
    let plugins: readonly InstalledPluginRef[] = [];
    let reason = "";
    try {
      const [resolved, installed] = await withTimeout(
        Promise.all([
          resolve({ settingSources: ["user"], managedSettings: MANAGED_LOCKS }),
          this.deps.installedPlugins(),
        ]),
        this.deps.readTimeoutMs ?? USER_MCP_POLICY_READ_TIMEOUT_MS,
      );
      if (!locksInForce(resolved)) {
        reason = "la politique gérée de la machine ne retient pas les verrous d'Open Space";
      } else if (installed.state === "ok") {
        plugins = (installed as { value: readonly InstalledPluginRef[] }).value;
        mode = "user";
      } else if (installed.state === "absent") {
        mode = "user";
      } else {
        reason = "les plugins installés de Claude Code n'ont pas pu être lus";
      }
    } catch (error) {
      reason = `la politique de la machine n'a pas pu être lue (${errorName(error)})`;
    }
    this.readAt = (this.deps.now ?? Date.now)();
    this.current = { mode, plugins };
    if (this.announced !== mode) {
      this.announced = mode;
      if (mode === "isolated") {
        log(
          `[connecteurs] ${reason} : sessions isolées, seuls les connecteurs du compte claude.ai sont chargés`,
        );
      }
    }
  }
}
