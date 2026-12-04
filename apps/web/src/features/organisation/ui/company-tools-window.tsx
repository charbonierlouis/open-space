"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { toolFailureView } from "./company-tools-view";
import { CompanyToolsEditor, type AddTool, type RemoveTool } from "./company-tools-editor";
import { useCompanyTools } from "./use-company-tools";
import { useOrganisation } from "./organisation-provider";

/**
 * Contenu de la fenêtre « Outils de l'entreprise » (réglages de l'entreprise) : le catalogue d'outils,
 * écrit par l'API. Retirer un outil le retire en cascade des bureaux et agents : l'Organisation est relue.
 */
export function CompanyToolsWindow() {
  const { state, api, setTools, retry } = useCompanyTools();
  const { reload } = useOrganisation();

  if (state.status === "loading") {
    return (
      <p role="status" className="text-sm text-[#5B5A66]">
        Chargement des outils…
      </p>
    );
  }
  if (state.status === "unavailable") {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p className="font-medium text-amber-800">
          Les outils ne sont pas disponibles pour le moment.
        </p>
        <button
          type="button"
          onClick={retry}
          className={`min-h-11 rounded-xl border border-[#D4D4DE] px-4 py-2 text-sm font-bold hover:bg-zinc-100 ${FOCUS_RING}`}
        >
          Réessayer
        </button>
      </div>
    );
  }

  const { tools } = state;
  // Forme fonctionnelle : des opérations concurrentes ne repartent pas d'une liste périmée.
  const onAdd: AddTool = async (draft) => {
    const result = await api.add(draft);
    if (!result.ok) return toolFailureView(result.error);
    setTools((current) => [...current, result.value]);
    return null;
  };
  const onRemove: RemoveTool = async (toolId) => {
    const result = await api.remove(toolId);
    if (!result.ok) return toolFailureView(result.error).message;
    setTools((current) => current.filter((tool) => tool.id !== toolId));
    reload();
    return null;
  };
  return <CompanyToolsEditor tools={tools} onAdd={onAdd} onRemove={onRemove} confirmRemoval />;
}
