"use client";

import { useId, useState, type FormEvent } from "react";
import { BuildingIcon } from "@/shared/ui/icons";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { ModalWindow } from "@/shared/ui/modal-window";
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
      icon={<BuildingIcon />}
      iconClassName="bg-accent/10 text-accent"
      onClose={acknowledgeWelcome}
      closeBlockedReason={saving ? SAVING_REASON : undefined}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {view.legacyNotice && (
          <p
            data-testid="legacy-notice"
            className="rounded-2xl border border-success/10 bg-success/10 px-4 py-3 text-sm font-semibold text-success"
          >
            {view.legacyNotice}
          </p>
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
            className={`h-12 rounded-2xl border border-line-strong px-4 text-base ${FOCUS_RING}`}
          />
          <p id={errorId} role="alert" className="min-h-5 text-sm font-semibold text-danger">
            {error}
          </p>
        </div>
        <p className="rounded-2xl bg-surface2 px-4 py-3 text-sm text-ink">{view.deviceNote}</p>
        <button
          type="submit"
          disabled={saving}
          className={`h-12 rounded-2xl bg-accent px-6 text-base font-bold text-on-accent enabled:hover:bg-accent-hover disabled:opacity-60 ${FOCUS_RING}`}
        >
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
