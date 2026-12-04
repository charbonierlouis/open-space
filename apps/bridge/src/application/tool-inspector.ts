import path from "node:path";
import { isInside } from "../domain/workspace/path-segments";
import { canonicalForm, type ResolvedTool } from "../domain/tools/fingerprint";
import { linkStatusOf, toolLinkReport, type ToolLinkReport } from "../domain/tools/link-status";
import { credentialKey } from "../domain/tools/credential";
import { validateToolRef, type ToolRef, type ValidTool } from "../domain/tools/tool-ref";
import type { BrowserLocator } from "./ports/browser-locator";
import type { Hasher } from "./ports/hasher";
import type { ProgramResolver } from "./ports/program-resolver";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/** Message de l'état `unlinked` du navigateur : rien n'est utilisable, la liaison propose Chromium. */
export const BROWSER_MISSING_MESSAGE =
  "aucun navigateur trouvé : reliez-le pour télécharger Chromium (environ 150 Mo)";

/**
 * Résultat de l'examen d'une référence : inutilisable (avec sa raison), navigateur (sans empreinte
 * ni autorisation locale : le serveur MCP du navigateur est le code du bridge), ou prête
 * (empreinte et état).
 */
export type Inspection =
  | { outcome: "unusable"; report: ToolLinkReport }
  | {
      outcome: "browser";
      tool: Extract<ValidTool, { kind: "browser" }>;
      /** Exécutable à lancer, présent si et seulement si le navigateur est `linked`. */
      executable?: string;
      report: ToolLinkReport;
    }
  | {
      outcome: "ready";
      tool: Exclude<ValidTool, { kind: "browser" }>;
      resolved: ResolvedTool;
      fingerprint: string;
      /** Clé du coffre (identifiant + empreinte exacte). */
      key: string;
      /** `linked`, `unlinked` ou `changed`. */
      report: ToolLinkReport;
    };

export interface ToolInspectorDeps {
  fs: WorkspaceFileSystem;
  hasher: Hasher;
  resolver: ProgramResolver;
  registry: ToolApprovalRegistry;
  /** Navigateur utilisable sur cet ordinateur (#120), sans effet de bord. */
  locator: BrowserLocator;
  /** Dossier des plugins (`OPEN_SPACE_PLUGINS_ROOT`), chemin absolu. */
  pluginsRoot: string;
}

type Resolution = { ok: true; resolved: ResolvedTool } | { ok: false; report: ToolLinkReport };

/**
 * Examine une référence d'outil SANS effet de bord : validation locale, résolution sur cet
 * ordinateur (programme dans le `PATH`, chemin réel du plugin), empreinte, puis état d'après
 * l'autorisation locale. Le bridge ne fait pas confiance à la référence reçue.
 */
export class ToolInspector {
  constructor(private readonly deps: ToolInspectorDeps) {}

  inspect(ref: ToolRef): Inspection {
    const validation = validateToolRef(ref);
    if (!validation.ok) {
      return { outcome: "unusable", report: toolLinkReport(ref.id, "invalid", validation.message) };
    }
    const tool = validation.tool;
    if (tool.kind === "browser") {
      const executable = this.deps.locator.locate();
      return executable === null
        ? {
            outcome: "browser",
            tool,
            report: toolLinkReport(tool.id, "unlinked", BROWSER_MISSING_MESSAGE),
          }
        : { outcome: "browser", tool, executable, report: toolLinkReport(tool.id, "linked") };
    }
    const resolution = this.resolve(tool);
    if (!resolution.ok) return { outcome: "unusable", report: resolution.report };
    const fingerprint = this.deps.hasher.sha256Hex(canonicalForm(resolution.resolved));
    const status = linkStatusOf(this.deps.registry.approvedFingerprint(tool.id), fingerprint);
    return {
      outcome: "ready",
      tool,
      resolved: resolution.resolved,
      fingerprint,
      key: credentialKey(tool.id, fingerprint),
      report: toolLinkReport(tool.id, status),
    };
  }

  private resolve(tool: Exclude<ValidTool, { kind: "browser" }>): Resolution {
    switch (tool.kind) {
      case "stdio": {
        const program = this.deps.resolver.resolve(tool.program);
        if (program === null) {
          return {
            ok: false,
            report: toolLinkReport(tool.id, "unreachable", "programme introuvable dans le PATH"),
          };
        }
        return { ok: true, resolved: { kind: "stdio", program, args: tool.args } };
      }
      case "remote":
        return { ok: true, resolved: { kind: "remote", transport: tool.transport, url: tool.url } };
      case "plugin":
        return this.resolvePlugin(tool.id, tool.segments);
    }
  }

  /** Plugin : chemin réel (liens suivis) STRICTEMENT à l'intérieur du dossier des plugins. */
  private resolvePlugin(id: string, segments: readonly string[]): Resolution {
    const { fs, pluginsRoot } = this.deps;
    const unusable = (status: "invalid" | "unreachable", message: string): Resolution => ({
      ok: false,
      report: toolLinkReport(id, status, message),
    });
    const root = fs.realPath(pluginsRoot);
    if (root === null) return unusable("unreachable", "dossier des plugins introuvable");
    const real = fs.realPath(path.join(root, ...segments));
    if (real === null)
      return unusable("unreachable", "plugin introuvable dans le dossier des plugins");
    if (real === root || !isInside(root, real, path.sep)) {
      return unusable("invalid", "le plugin doit se trouver dans le dossier des plugins");
    }
    if (!fs.isDirectory(real)) return unusable("invalid", "le plugin doit être un dossier");
    return { ok: true, resolved: { kind: "plugin", realPath: real } };
  }
}
