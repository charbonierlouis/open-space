"use client";

import { useMemo } from "react";
import {
  CompanyToolsWindow,
  type ToolLinking,
} from "@/features/organisation/ui/company-tools-window";
import { useLiveWork } from "./live-work-provider";

/**
 * Fenêtre « Outils de l'entreprise » reliée à la liaison des outils de l'ordinateur (#117) : seul
 * endroit qui la branche sur le canal du bridge (composition). Relier n'est qu'une demande.
 */
export function CompanyToolsHost() {
  const { linked, toolLinks, claudeImport, claudeConnectors, claudeDesktopImport } = useLiveWork();
  const { state, link, check } = toolLinks;
  const linking = useMemo<ToolLinking>(
    () => ({
      links: { bridgeLinked: linked, reports: state.reports },
      link,
      check,
    }),
    [linked, state.reports, link, check],
  );
  return (
    <CompanyToolsWindow
      linking={linking}
      claudeImport={claudeImport}
      claudeConnectors={claudeConnectors}
      claudeDesktopImport={claudeDesktopImport}
    />
  );
}
