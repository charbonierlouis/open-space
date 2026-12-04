"use client";

import { useEffect } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { ToolRef } from "../domain/tool";
import { toolFailureView, type ToolLinks } from "./company-tools-view";
import { toolsToCheck } from "./tool-link-state";
import { CompanyToolsEditor, type AddTool, type RemoveTool } from "./company-tools-editor";
import { useCompanyTools } from "./use-company-tools";
import { useOrganisation } from "./organisation-provider";

/**
 * Liaison des outils à l'ordinateur (#117), fournie par la composition (`src/app`) : états connus,
 * DEMANDE de liaison et vérification d'état ; chaque demande renvoie `false` si rien n'est parti.
 */
export interface ToolLinking {
  readonly links: ToolLinks;
  link: (tool: ToolRef) => boolean;
  check: (tools: readonly ToolRef[]) => boolean;
}

const LINK_FAILED = "Impossible de joindre le bridge : vérifiez qu'il est lancé et relié.";

/**
 * Contenu de la fenêtre « Outils de l'entreprise » (réglages de l'entreprise) : le catalogue d'outils,
 * écrit par l'API. Retirer un outil le retire en cascade des bureaux et agents : l'Organisation est relue.
 */
export function CompanyToolsWindow({ linking }: { linking?: ToolLinking }) {
  const { state, api, setTools, retry } = useCompanyTools();
  const { reload } = useOrganisation();

  // À l'ouverture, et au retour du bridge : l'état de chaque outil est demandé (sans effet de bord).
  const loaded = state.status === "ready" ? state.tools : null;
  const bridgeLinked = linking?.links.bridgeLinked ?? false;
  const check = linking?.check;
  useEffect(() => {
    if (loaded && bridgeLinked) check?.(toolsToCheck(loaded));
    // `loaded` suit le catalogue : un outil ajouté voit aussi son état demandé.
  }, [loaded, bridgeLinked, check]);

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
  return (
    <CompanyToolsEditor
      tools={tools}
      links={linking?.links}
      onLink={linking ? (tool) => (linking.link(tool) ? null : LINK_FAILED) : undefined}
      onAdd={onAdd}
      onRemove={onRemove}
      confirmRemoval
    />
  );
}
