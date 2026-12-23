"use client";

import type { ToolRef } from "../domain/tool";
import type { ToolAccess } from "../domain/tool-access";
import { ToolAccessPicker } from "./tool-access-picker";
import { switchAllMode, toggleTool, toolAccessView } from "./tool-access-view";

/**
 * Champ « Outils du bureau » / « Outils de X » : branche le modèle de vue (`tool-access-view`) sur le
 * choix. Le niveau supérieur ne propose que ce qu'il permet (`offeredIds`).
 */
export function ToolAccessField({
  level,
  subjectName,
  parent,
  companyTools,
  offeredIds,
  access,
  onChange,
  disabled,
  title,
  description,
}: {
  /** Phrase sous le titre. */
  description?: string;
  /** Titre propre à l'appelant (« Outils d'Alice » d'une copie, #444). */
  title?: string;
  level: "office" | "agent";
  subjectName: string;
  parent: "company" | "office";
  companyTools: readonly ToolRef[];
  offeredIds: readonly string[];
  access: ToolAccess;
  onChange: (access: ToolAccess) => void;
  disabled?: boolean;
}) {
  const view = toolAccessView({ level, subjectName, parent, companyTools, offeredIds, access });
  return (
    <ToolAccessPicker
      view={title === undefined ? view : { ...view, title }}
      disabled={disabled}
      description={description}
      onSwitchAll={(all) => onChange(switchAllMode(access, all, offeredIds))}
      onToggle={(toolId) => onChange(toggleTool(access, toolId, offeredIds))}
    />
  );
}
