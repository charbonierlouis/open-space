"use client";

import { BUTTON } from "@/shared/ui/button";
import { useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { describeToolsFailure } from "./company-tools-view";
import { useOrganisation } from "./organisation-provider";
import { ToolAccessField } from "./tool-access-field";
import { sameToolAccess, submittableAccess } from "./tool-access-view";
import { useCompanyTools } from "./use-company-tools";

/**
 * « Outils du bureau » (dans la carte d'un bureau) : parmi ceux de l'entreprise, tous par défaut (mode
 * hérité). Enregistrer écrit l'accès du bureau puis relit l'Organisation ; réduire la sélection retire les
 * outils perdus des agents du bureau qui avaient une sélection explicite (cascade du serveur).
 */
export function OfficeToolsPanel({
  officeId,
  pending,
  onPendingChange,
  onSaved,
  onCancel,
}: {
  officeId: Id;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const { offices, reload } = useOrganisation();
  const { state, api, retry } = useCompanyTools();
  const office = offices.find((candidate) => candidate.id === officeId) ?? null;
  const [draft, setDraft] = useState(office?.toolAccess ?? { mode: "inherit" as const });
  const [error, setError] = useState<string | null>(null);

  if (state.status === "loading" || !office) {
    return (
      <p role="status" className="text-sm text-muted">
        Chargement des outils…
      </p>
    );
  }
  if (state.status === "unavailable") {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p className="font-medium text-warning">
          Les outils ne sont pas disponibles pour le moment.
        </p>
        <button type="button" onClick={retry} className={BUTTON.secondary}>
          Réessayer
        </button>
      </div>
    );
  }

  const companyIds = state.tools.map((tool) => tool.id);
  const toSend = submittableAccess(draft, companyIds);
  const changed = !sameToolAccess(office.toolAccess, toSend);

  const save = async () => {
    if (pending || !changed) return;
    onPendingChange(true);
    setError(null);
    const result = await api.setOfficeAccess(officeId, toSend);
    onPendingChange(false);
    if (!result.ok) {
      setError(describeToolsFailure(result.error));
      return;
    }
    reload();
    onSaved("Outils du bureau enregistrés.");
  };

  return (
    <div className="flex flex-col gap-3">
      <ToolAccessField
        level="office"
        subjectName={office.name}
        parent="company"
        companyTools={state.tools}
        offeredIds={companyIds}
        access={draft}
        onChange={setDraft}
        disabled={pending}
      />
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending || !changed}
          onClick={() => void save()}
          className={BUTTON.primary}
        >
          {pending ? "Enregistrement…" : "Enregistrer les outils"}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className={BUTTON.secondary}>
          Annuler
        </button>
      </div>
    </div>
  );
}
