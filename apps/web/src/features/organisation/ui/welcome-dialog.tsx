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
      iconClassName="bg-[#E0E7FF] text-[#4338CA]"
      onClose={acknowledgeWelcome}
      closeBlockedReason={saving ? SAVING_REASON : undefined}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {view.legacyNotice && (
          <p
            data-testid="legacy-notice"
            className="rounded-2xl border border-[#86EFAC] bg-[#F0FDF4] px-4 py-3 text-sm font-semibold text-[#14532D]"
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
            className={`h-12 rounded-2xl border border-zinc-300 px-4 text-base ${FOCUS_RING}`}
          />
          <p id={errorId} role="alert" className="min-h-5 text-sm font-semibold text-[#991B1B]">
            {error}
          </p>
        </div>
        <p className="rounded-2xl bg-zinc-100 px-4 py-3 text-sm text-[#3F3E4A]">
          {view.deviceNote}
        </p>
        <button
          type="submit"
          disabled={saving}
          className={`h-12 rounded-2xl bg-[#4F46E5] px-6 text-base font-bold text-white enabled:hover:bg-[#4338CA] disabled:opacity-60 ${FOCUS_RING}`}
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
