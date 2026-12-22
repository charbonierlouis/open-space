"use client";

import { useId, useState, type FormEvent } from "react";
import { BUTTON } from "@/shared/ui/button";
import { Callout } from "@/shared/ui/callout";
import { ModalWindow } from "@/shared/ui/modal-window";
import { FIELD } from "@/shared/ui/surface";
import type { CompanyApiFailure } from "../application/company-api";
import type { Welcome } from "../application/load-company";
import { useCompany } from "./company-provider";
import { needsRename, welcomeView } from "./welcome-view";

const SAVING_REASON = "Enregistrement du nom en cours";

function failureMessage(failure: CompanyApiFailure): string {
  return failure.kind === "rejected"
    ? failure.message
    : "Le nom n'a pas pu être enregistré pour le moment. Réessayez, ou changez-le plus tard.";
}

/** Fenêtre « Votre entreprise est prête » : montrée une fois à la première connexion. */
function WelcomeWindow({ welcome, companyName }: { welcome: Welcome; companyName: string }) {
  const { rename, acknowledgeWelcome } = useCompany();
  const view = welcomeView(welcome);
  const [name, setName] = useState(companyName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (needsRename(companyName, name)) {
      setSaving(true);
      setError(null);
      const result = await rename(name);
      setSaving(false);
      if (!result.ok) {
        setError(failureMessage(result.error));
        return;
      }
    }
    acknowledgeWelcome();
  };

  return (
    <ModalWindow
      title={view.title}
      subtitle={view.subtitle}
      onClose={acknowledgeWelcome}
      closeBlockedReason={saving ? SAVING_REASON : undefined}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {view.legacyNotice && (
          <Callout tone="success" title={view.legacyNotice} testId="legacy-notice" />
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-sm font-bold">
            {view.nameLabel}
          </label>
          <input
            id={inputId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="organization"
            maxLength={80}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            className={`${FIELD} text-base`}
          />
          <p id={errorId} role="alert" className="min-h-5 text-sm font-semibold text-danger">
            {error && <span aria-hidden="true">⚠ </span>}
            {error}
          </p>
        </div>
        <p className="rounded-2xl bg-surface2 px-4 py-3 text-sm text-ink">{view.deviceNote}</p>
        <button type="submit" disabled={saving} className={BUTTON.primary}>
          {saving ? "Enregistrement…" : view.confirmLabel}
        </button>
      </form>
    </ModalWindow>
  );
}

/** Monte la fenêtre d'accueil quand la connexion vient de créer ou de rattacher l'entreprise. */
export function WelcomeDialog() {
  const { state } = useCompany();
  if (state.status !== "ready" || state.welcome === null) return null;
  return <WelcomeWindow welcome={state.welcome} companyName={state.company.name} />;
}
