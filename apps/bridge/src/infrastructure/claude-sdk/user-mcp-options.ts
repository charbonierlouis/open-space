import type { Options } from "@anthropic-ai/claude-agent-sdk";

/**
 * Mode des sessions qui lisent les serveurs MCP de l'utilisateur (#290, D3) :
 *  - `user` : réglages `user` lus (`~/.claude.json` et ses serveurs), verrous gérés en vigueur ;
 *  - `isolated` : aucun réglage de fichier, configuration MCP stricte ; seuls les connecteurs du
 *    compte claude.ai restent. Repli quand la politique gérée de la machine écarte nos verrous.
 */
export type UserMcpMode = "user" | "isolated";

/** Plugin installé dans Claude Code (`nom@marketplace`), avec son dossier s'il est connu. */
export interface InstalledPluginRef {
  id: string;
  installPath?: string | undefined;
}

/** État de la politique vu par une session : mode et plugins installés. */
export interface UserMcpSnapshot {
  mode: UserMcpMode;
  plugins: readonly InstalledPluginRef[];
}

/** Source de l'état de la politique (la session lit l'instantané ; la lecture se fait avant). */
export interface UserMcpState {
  ensureFresh(): Promise<void>;
  snapshot(): UserMcpSnapshot;
}

/**
 * Verrous demandés au niveau géré. `allowManagedHooksOnly` : aucun crochet de l'utilisateur, des
 * projets ni de leurs plugins ne s'exécute. `allowManagedPermissionRulesOnly` : les règles
 * `permissions.allow` / `defaultMode` de l'utilisateur et les `allowedTools` sont sans effet : seules
 * la garde du bridge (crochet `PreToolUse`) et `canUseTool` décident.
 */
export const MANAGED_LOCKS = {
  allowManagedHooksOnly: true,
  allowManagedPermissionRulesOnly: true,
} satisfies NonNullable<Options["managedSettings"]>;

const normalizePath = (value: string): string => value.replace(/\\/g, "/").replace(/\/+$/, "");

/**
 * Identifiants des plugins installés à couper pour une session : ceux que l'utilisateur a activés
 * dans ses réglages et que l'agent n'a PAS reliés (les plugins reliés à l'agent restent chargés par
 * l'option `plugins`). Un plugin est relié si son dossier ou son identifiant correspond.
 */
export function pluginIdsToNeutralize(
  installed: readonly InstalledPluginRef[],
  linkedPaths: readonly string[],
  linkedIds: readonly string[] = [],
): string[] {
  const paths = new Set(linkedPaths.map(normalizePath));
  const linked = new Set(linkedIds);
  for (const plugin of installed) {
    if (plugin.installPath !== undefined && paths.has(normalizePath(plugin.installPath))) {
      linked.add(plugin.id);
    }
  }
  return [...new Set(installed.map((plugin) => plugin.id))].filter((id) => !linked.has(id));
}

/**
 * Options de session pour lire (ou non) les serveurs MCP de l'utilisateur (#290, D3). Toujours : mode
 * de permission fixé (omis, le SDK retomberait sur « auto ») et verrous gérés.
 * Mode `user` : les plugins activés par l'utilisateur sont coupés (`enabledPlugins: false` au niveau
 * des réglages passés par le bridge, qui l'emporte sur `user`), sinon leurs skills, sous-agents,
 * serveurs MCP et `allowed-tools` se chargeraient dans toute session.
 */
export function userMcpOptions(
  mode: UserMcpMode,
  neutralizedPluginIds: readonly string[],
): Pick<
  Options,
  "settingSources" | "managedSettings" | "permissionMode" | "strictMcpConfig" | "settings"
> {
  if (mode === "isolated") {
    return {
      settingSources: [],
      strictMcpConfig: true,
      managedSettings: { ...MANAGED_LOCKS },
      permissionMode: "default",
    };
  }
  return {
    settingSources: ["user"],
    managedSettings: { ...MANAGED_LOCKS },
    permissionMode: "default",
    ...(neutralizedPluginIds.length === 0
      ? {}
      : {
          settings: {
            enabledPlugins: Object.fromEntries(neutralizedPluginIds.map((id) => [id, false])),
          },
        }),
  };
}
