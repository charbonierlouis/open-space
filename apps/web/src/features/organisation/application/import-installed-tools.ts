import type { ToolDraft, ToolRef } from "../domain/tool";
import { addTool } from "../domain/tool";
import {
  draftOfImportEntry,
  entryAvailability,
  uniqueToolId,
  type DiscoveryReport,
} from "../domain/tool-import";
import type { ImportSelection } from "./tool-import-list";

/**
 * Où l'import ajoute les outils : uniquement le catalogue de l'entreprise (jamais un bureau ni un
 * agent). Les réglages passent par l'API (cas d'usage `AddCompanyTool` côté serveur), la création par
 * la liste locale envoyée avec le modèle. Rend le message du refus, ou `null` si l'outil est ajouté.
 */
export interface ToolImportTarget {
  add(draft: ToolDraft, tool: ToolRef): Promise<{ readonly message: string } | null>;
}

/** Issue de l'import : outils ajoutés et refus par entrée. */
export interface ImportOutcome {
  readonly added: readonly { readonly entryId: string; readonly tool: ToolRef }[];
  readonly failed: readonly {
    readonly entryId: string;
    readonly name: string;
    readonly message: string;
  }[];
}

/**
 * Cas d'usage : importer les entrées cochées de la liste découverte (#148). Chaque entrée passe par
 * la validation du domaine des outils (`addTool` : règles de l'ajout manuel, unicité, plafond
 * `MAX_COMPANY_TOOLS`) puis par l'ajout existant ; un échec n'arrête pas les suivantes. Depuis #290,
 * seuls les plugins s'importent (les connecteurs viennent de Claude Code) : aucun secret n'est concerné.
 * Ajouter n'est pas relier : la confirmation locale de #117 reste nécessaire.
 */
export class ImportInstalledTools {
  constructor(
    private readonly deps: {
      readonly target: ToolImportTarget;
    },
  ) {}

  async execute(input: {
    readonly report: DiscoveryReport;
    readonly existing: readonly ToolRef[];
    readonly selection: ImportSelection;
  }): Promise<ImportOutcome> {
    const { report, existing, selection } = input;
    const current: ToolRef[] = [...existing];
    const added: { entryId: string; tool: ToolRef }[] = [];
    const failed: { entryId: string; name: string; message: string }[] = [];

    for (const entry of report.entries) {
      if (!selection.checked.has(entry.entryId)) continue;
      // Les mêmes garde-fous que la liste : une entrée refusée n'est jamais ajoutée, un doublon non plus.
      if (!entry.importable) continue;
      const availability = entryAvailability(entry, current);
      if (!availability.selectable && availability.reason === "already_in_company") {
        failed.push({
          entryId: entry.entryId,
          name: entry.tool.name,
          message: "Déjà dans l'entreprise.",
        });
        continue;
      }
      const id = uniqueToolId(entry.tool.id, new Set(current.map((tool) => tool.id)));
      const draft = draftOfImportEntry(entry, id);
      if (draft === null) continue;
      const name = entry.tool.name;
      const created = addTool(current, draft);
      if (!created.ok) {
        failed.push({ entryId: entry.entryId, name, message: created.error.message });
        continue;
      }
      const refusal = await this.deps.target.add(draft, created.value);
      if (refusal) {
        failed.push({ entryId: entry.entryId, name, message: refusal.message });
        continue;
      }
      current.push(created.value);
      added.push({ entryId: entry.entryId, tool: created.value });
    }
    return { added, failed };
  }
}
