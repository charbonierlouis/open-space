import { bearerHeadersOf, credentialKey } from "../domain/tools/credential";
import { partitionByLink, toolLinkReport, type ToolLinkReport } from "../domain/tools/link-status";
import type { ToolRef } from "../domain/tools/tool-ref";
import type { LaunchTool } from "./ports/agent-session-launcher";
import type { CredentialStore } from "./ports/credential-store";
import type { ToolInspector } from "./tool-inspector";

/** Outil relié à charger dans une session. */
export interface LoadedTool {
  id: string;
  /** Clé du coffre (identifiant + empreinte exacte). */
  key: string;
  launch: LaunchTool;
}

export interface ToolSelection {
  loaded: LoadedTool[];
  unavailable: ToolLinkReport[];
  /**
   * Navigateur utilisable (#120) : outil `browser` relié. Ce n'est pas un outil chargé (aucun
   * serveur externe) : le serveur MCP du navigateur est celui du bridge.
   */
  browser?: { executable: string };
}

/**
 * Choisit les outils d'une session à partir de `task.assign.tools` : seuls les outils RELIÉS pour
 * leur empreinte exacte sont chargés ; les autres sont listés avec leur raison. Aucun effet de
 * bord : jamais d'invite (aucun démarrage automatique sans autorisation locale).
 */
export class SelectSessionTools {
  constructor(
    private readonly inspector: ToolInspector,
    private readonly credentials: CredentialStore,
  ) {}

  execute(refs: readonly ToolRef[]): ToolSelection {
    const seen = new Set<string>();
    const items = refs.map((ref) => {
      // Même nom de serveur MCP : le second écraserait le premier dans la session.
      if (seen.has(ref.id)) {
        return {
          report: toolLinkReport(ref.id, "invalid", "identifiant en double"),
          loaded: undefined,
        };
      }
      seen.add(ref.id);
      const inspection = this.inspector.inspect(ref);
      if (inspection.outcome === "browser") {
        const browser =
          inspection.executable === undefined ? undefined : { executable: inspection.executable };
        return { report: inspection.report, loaded: undefined, browser };
      }
      if (inspection.outcome === "unusable" || inspection.report.status !== "linked") {
        return { report: inspection.report, loaded: undefined };
      }
      const { tool, resolved, key } = inspection;
      const credential = this.credentials.get(credentialKey(tool.id, inspection.fingerprint));
      let launch: LaunchTool;
      switch (resolved.kind) {
        case "stdio":
          launch = {
            kind: "stdio",
            id: tool.id,
            command: resolved.program,
            args: [...resolved.args],
            ...(credential?.kind === "env" ? { env: credential.env } : {}),
          };
          break;
        case "remote":
          launch = {
            kind: "remote",
            id: tool.id,
            transport: resolved.transport,
            url: resolved.url,
            ...(credential?.kind === "headers" ? { headers: credential.headers } : {}),
            // Connexion OAuth (#191) : le jeton d'accès part en `Authorization: Bearer`.
            ...(credential?.kind === "oauth" ? { headers: bearerHeadersOf(credential) } : {}),
          };
          break;
        case "plugin":
          launch = { kind: "plugin", id: tool.id, path: resolved.realPath };
          break;
      }
      return { report: inspection.report, loaded: { id: tool.id, key, launch } };
    });
    const { loaded, unavailable } = partitionByLink(items);
    const browser = loaded.find((item) => "browser" in item && item.browser)?.browser;
    return {
      loaded: loaded.flatMap((item) => (item.loaded ? [item.loaded] : [])),
      unavailable,
      ...(browser ? { browser } : {}),
    };
  }
}
