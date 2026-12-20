import {
  BROWSER_TOOL_ID,
  addTool,
  slugifyToolName,
  type ToolDraft,
  type ToolRef,
} from "../domain/tool";
import type { OrganisationError } from "../domain/errors";

// Formulaire « Ajouter un plugin » (#118) : un nom et un chemin relatif au dossier des plugins. Les
// refus du domaine (`addTool`) sont rendus sur le champ concerné. Aucun secret n'est saisi.

export interface PluginForm {
  readonly name: string;
  readonly path: string;
}

export const EMPTY_PLUGIN_FORM: PluginForm = { name: "", path: "" };

export interface PluginFormErrors {
  readonly name?: string;
  readonly path?: string;
  readonly form?: string;
}

export type PluginFormResult =
  | { readonly ok: true; readonly draft: ToolDraft; readonly tool: ToolRef }
  | { readonly ok: false; readonly errors: PluginFormErrors };

const NAME_TAKEN = "Un outil de ce nom existe déjà dans l'entreprise.";
const NAME_UNUSABLE = "Le nom doit contenir au moins une lettre ou un chiffre.";

/** Refus du domaine → champ du formulaire (l'identifiant se déduit du nom : son refus porte sur le nom). */
function pluginErrorOf(error: OrganisationError, name: string): { field: string; message: string } {
  if (error.code === "tool_exists") return { field: "name", message: NAME_TAKEN };
  if (error.code === "invalid" && error.field === "id") {
    const reserved = slugifyToolName(name) === BROWSER_TOOL_ID;
    return { field: "name", message: reserved ? error.message : NAME_UNUSABLE };
  }
  return "field" in error
    ? { field: error.field, message: error.message }
    : { field: "form", message: error.message };
}

export function validatePluginForm(
  existing: readonly ToolRef[],
  form: PluginForm,
): PluginFormResult {
  const draft: ToolDraft = { kind: "plugin", name: form.name, path: form.path };
  const added = addTool(existing, draft);
  if (added.ok) return { ok: true, draft, tool: added.value };
  const { field, message } = pluginErrorOf(added.error, form.name);
  const known = ["name", "path"].includes(field) ? field : "form";
  return { ok: false, errors: { [known]: message } };
}
