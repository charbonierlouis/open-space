import { readFileSync } from "node:fs";
import { TOOL_ID_PATTERN } from "@open-space/shared/domain";
import type { ToolApprovalRegistry } from "../../application/ports/tool-approval-registry";
import { writePrivateFile } from "./private-files";

/**
 * Liste d'autorisation locale : `~/.open-space/approvals.json` (0600). Ne contient que des
 * identifiants et des empreintes (jamais une commande, une URL ni une clé). Chargée au démarrage ;
 * un fichier illisible ou des entrées invalides n'autorisent RIEN (refus par défaut).
 */
export class FileToolApprovalRegistry implements ToolApprovalRegistry {
  private readonly approvals = new Map<string, string>();

  constructor(private readonly file: string) {
    this.load();
  }

  approvedFingerprint(toolId: string): string | undefined {
    return this.approvals.get(toolId);
  }

  approve(toolId: string, fingerprint: string): void {
    const previous = this.approvals.get(toolId);
    this.approvals.set(toolId, fingerprint);
    try {
      this.save();
    } catch (err) {
      // Pas d'accord en mémoire que le disque n'a pas enregistré.
      if (previous === undefined) this.approvals.delete(toolId);
      else this.approvals.set(toolId, previous);
      throw err;
    }
  }

  private load(): void {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      return;
    }
    if (typeof data !== "object" || data === null) return;
    const tools: unknown = (data as { tools?: unknown }).tools;
    if (typeof tools !== "object" || tools === null || Array.isArray(tools)) return;
    for (const [id, fingerprint] of Object.entries(tools)) {
      if (TOOL_ID_PATTERN.test(id) && typeof fingerprint === "string" && fingerprint !== "") {
        this.approvals.set(id, fingerprint);
      }
    }
  }

  private save(): void {
    const tools = Object.fromEntries(this.approvals);
    writePrivateFile(this.file, `${JSON.stringify({ version: 1, tools }, null, 2)}\n`);
  }
}
