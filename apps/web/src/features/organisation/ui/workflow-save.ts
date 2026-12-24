import type { WorkflowApi } from "../application/workflow-api";
import { err, ok, type Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import type { AgentCheck, GroupCheck } from "../domain/workflow";
import {
  locateError,
  validateEditor,
  type EditorError,
  type EditorForm,
} from "./workflow-editor-view";

/**
 * Enregistre le workflow de l'éditeur : validé d'abord par le domaine (un workflow incohérent ne part
 * pas), puis créé (`editing` absent) ou modifié. Toute erreur est placée sur l'étape concernée.
 */
export async function saveWorkflow({
  api,
  form,
  editing,
  isAgent,
  isGroup,
}: {
  api: WorkflowApi;
  form: EditorForm;
  editing: Workflow | null;
  isAgent: AgentCheck;
  isGroup?: GroupCheck;
}): Promise<Result<Workflow, EditorError>> {
  if (editing?.origin === "builtin") {
    const message = "Un workflow par défaut ne se modifie pas : dupliquez-le pour l'adapter.";
    return err({ scope: "workflow", field: null, message, summary: message });
  }
  const checked = validateEditor(form, isAgent, isGroup);
  if (checked.error) return err(checked.error);
  const sent = editing
    ? await api.update(editing.id, checked.draft)
    : await api.create(checked.draft);
  if (sent.ok) return ok(sent.value);
  const { error } = sent;
  if (error.kind === "rejected") {
    return err(locateError(form, { field: error.field, message: error.message }));
  }
  const message =
    error.kind === "unauthenticated"
      ? "Votre session a expiré : reconnectez-vous pour enregistrer."
      : "Le workflow n'a pas pu être enregistré. Vérifiez la connexion et réessayez.";
  return err({ scope: "workflow", field: null, message, summary: message });
}
