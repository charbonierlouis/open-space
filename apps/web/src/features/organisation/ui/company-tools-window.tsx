"use client";

import { useEffect, useMemo, useRef } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { ToolRef } from "../domain/tool";
import { LINK_FAILED, toolFailureView, type ToolLinks } from "./company-tools-view";
import type { ToolProbeBridge } from "../application/tool-probe-bridge";
import { composeAddByAddress } from "./compose-add-by-address";
import { composeConnectorSearch } from "./compose-connector-search";
import { composeConnectFeatured } from "./compose-connect-featured";
import { toolsToCheck } from "./tool-link-state";
import { shouldCheckTools, toolsCheckKey } from "./tools-check";
import type { ClaudeImportAccess } from "./claude-import-access";
import { CompanyToolsEditor, type AddTool, type RemoveTool } from "./company-tools-editor";
import { useCompanyTools } from "./use-company-tools";
import { useOrganisation } from "./organisation-provider";
import type { ToolLinkMethod } from "@open-space/shared/domain";

/**
 * Liaison des outils à l'ordinateur (#117), fournie par la composition (`src/app`) : états connus,
 * DEMANDE de liaison et vérification d'état ; chaque demande renvoie `false` si rien n'est parti.
 */
export interface ToolLinking {
  readonly links: ToolLinks;
  link: (tool: ToolRef, method?: ToolLinkMethod) => boolean;
  check: (tools: readonly ToolRef[]) => boolean;
  /** Détection d'un serveur MCP par son adresse (#194) ; absente : « Ajouter un connecteur » sans détection. */
  readonly probe?: ToolProbeBridge;
}

/**
 * Contenu de la fenêtre « Outils de l'entreprise » (réglages de l'entreprise) : le catalogue d'outils,
 * écrit par l'API. Retirer un outil le retire en cascade des bureaux et agents : l'Organisation est relue.
 */
export function CompanyToolsWindow({
  linking,
  claudeImport,
}: {
  linking?: ToolLinking;
  /** « Importer depuis mon Claude » (#148), fourni par la composition. */
  claudeImport?: ClaudeImportAccess;
}) {
  const { state, api, setTools, retry } = useCompanyTools();
  const { reload } = useOrganisation();

  // À l'ouverture, et au retour du bridge : l'état de chaque outil est demandé (sans effet de bord).
  const loaded = state.status === "ready" ? state.tools : null;
  const bridgeLinked = linking?.links.bridgeLinked ?? false;
  // `check` peut changer d'identité : on garde la dernière version sans relancer l'effet.
  const checkRef = useRef(linking?.check);
  useEffect(() => {
    checkRef.current = linking?.check;
  });
  const lastSent = useRef<string | null>(null);
  const checkKey = loaded ? toolsCheckKey(loaded) : null;
  useEffect(() => {
    if (!bridgeLinked) {
      lastSent.current = null; // au retour du bridge, on revérifie
      return;
    }
    if (
      !loaded ||
      !shouldCheckTools({ previous: lastSent.current, next: checkKey, connected: true })
    ) {
      return;
    }
    lastSent.current = checkKey;
    checkRef.current?.(toolsToCheck(loaded));
    // `loaded` n'est lu que quand `checkKey` change : un nouvel état des liaisons ne relance rien.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkKey, bridgeLinked]);

  // « Ajouter un autre connecteur » par adresse : détection, ajout par l'API, puis demande de liaison.
  const probe = linking?.probe;
  const link = linking?.link;
  const byAddress = useMemo(
    () =>
      probe && link
        ? composeAddByAddress(
            probe,
            {
              add: async (draft) => {
                const result = await api.add(draft);
                if (result.ok) setTools((current) => [...current, result.value]);
                return result;
              },
            },
            { link: (tool) => link(tool) },
          )
        : undefined,
    [probe, link, api, setTools],
  );

  const connectorSearch = useMemo(() => composeConnectorSearch(), []);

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
  // « Connecter » : le cas d'usage ajoute par l'API (la liste locale suit), puis demande la liaison.
  const onConnect = composeConnectFeatured(
    {
      add: async (draft) => {
        const result = await api.add(draft);
        if (result.ok) setTools((current) => [...current, result.value]);
        return result;
      },
    },
    { link: (tool) => linking?.link(tool) ?? false },
  );
  return (
    <CompanyToolsEditor
      tools={tools}
      onConnect={onConnect}
      byAddress={byAddress}
      connectorSearch={connectorSearch}
      links={linking?.links}
      onLink={
        linking ? (tool, method) => (linking.link(tool, method) ? null : LINK_FAILED) : undefined
      }
      onAdd={onAdd}
      onRemove={onRemove}
      confirmRemoval
      claudeImport={claudeImport}
    />
  );
}
