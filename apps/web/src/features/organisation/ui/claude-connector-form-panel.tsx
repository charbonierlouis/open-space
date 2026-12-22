"use client";

import { CARD } from "@/shared/ui/surface";
import { useId, useState, type FormEvent } from "react";
import type { ClaudeConnectorDraft } from "@open-space/shared/domain";
import type { ConnectorSearchApi } from "../application/connector-search-api";
import {
  FEATURED_CONNECTORS,
  featuredConnectorDraft,
} from "../domain/catalogue/featured-connectors";
import { connectorPrefillOf, type ConnectorSuggestion } from "../domain/connector-registry";
import {
  CONNECTORS_TEXT,
  EMPTY_CONNECTOR_FORM,
  connectorFormOf,
  validateConnectorForm,
  type ConnectorForm,
  type ConnectorFormErrors,
} from "./claude-connectors-view";
import { ConnectorSearchPanel } from "./connector-search-panel";
import { Field, focusFirst, input, primary, quiet, secondary } from "./tool-form-parts";

const TRANSPORT_CHOICES = [
  { value: "http", label: "Serveur distant (HTTP)" },
  { value: "sse", label: "Serveur distant (SSE)" },
  { value: "stdio", label: "Commande locale (avancé)" },
] as const;

const FIELD_ORDER = ["name", "url", "command"] as const;

/**
 * « Ajouter un connecteur » à Claude Code (#290) : un nom, un type et l'adresse du serveur (ou la
 * commande locale). Le brouillon part au bridge, qui demande l'accord sur l'ordinateur : aucune clé,
 * aucun jeton n'est saisi ici (« Les clés éventuelles se saisissent sur l'ordinateur »). Les
 * connecteurs courants et la recherche dans le registre officiel MCP ne font que PRÉREMPLIR le formulaire.
 */
export function ClaudeConnectorFormPanel({
  search,
  adding,
  onAdd,
  onCancel,
}: {
  /** Recherche dans le registre officiel MCP (#195) ; absente : pas de champ de recherche. */
  search?: ConnectorSearchApi;
  /** Un ajout est en cours (attente de l'accord sur l'ordinateur). */
  adding: boolean;
  /** Envoie le brouillon au bridge ; rend `true` s'il est ajouté (le formulaire se ferme). */
  onAdd: (draft: ClaudeConnectorDraft) => Promise<boolean>;
  onCancel: () => void;
}) {
  const uid = useId();
  const [form, setForm] = useState<ConnectorForm>(EMPTY_CONNECTOR_FORM);
  const [errors, setErrors] = useState<ConnectorFormErrors>({});
  const local = form.transport === "stdio";
  const set = (patch: Partial<ConnectorForm>) => setForm((current) => ({ ...current, ...patch }));

  const prefill = (next: ConnectorForm) => {
    setForm(next);
    setErrors({});
    queueMicrotask(() => document.getElementById(`${uid}-name`)?.focus());
  };

  const choose = (suggestion: ConnectorSuggestion) => {
    const filled = connectorPrefillOf(suggestion);
    if (filled) prefill(connectorFormOf(filled));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (adding) return;
    const result = validateConnectorForm(form);
    if (!result.ok) {
      setErrors(result.errors);
      focusFirst(uid, FIELD_ORDER, result.errors);
      return;
    }
    setErrors({});
    await onAdd(result.draft);
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      aria-label="Ajouter un connecteur"
      className={`${CARD} flex flex-col gap-4`}
    >
      <h4 className="text-base font-bold">Ajouter un connecteur à Claude Code</h4>
      <p role="note" className="text-sm text-ink">
        {CONNECTORS_TEXT.approval} {CONNECTORS_TEXT.keys}
      </p>

      <fieldset disabled={adding} className="flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-1.5 text-sm font-bold">Connecteurs courants</legend>
        <ul className="flex flex-wrap gap-2">
          {FEATURED_CONNECTORS.map((connector) => (
            <li key={connector.name}>
              <button
                type="button"
                onClick={() => prefill(connectorFormOf(featuredConnectorDraft(connector)))}
                className={secondary}
              >
                {`Préremplir ${connector.name}`}
              </button>
            </li>
          ))}
        </ul>
      </fieldset>

      {search && <ConnectorSearchPanel api={search} disabled={adding} onChoose={choose} />}

      <fieldset disabled={adding} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <Field id={`${uid}-name`} text="Nom du connecteur" error={errors.name}>
          {(props) => (
            <input
              {...props}
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="mon-connecteur"
              value={form.name}
              onChange={(event) => set({ name: event.target.value })}
              className={input}
            />
          )}
        </Field>
        <div>
          <label htmlFor={`${uid}-transport`} className="mb-1.5 block text-sm font-bold">
            Type de connecteur
          </label>
          <select
            id={`${uid}-transport`}
            value={form.transport}
            onChange={(event) =>
              set({ transport: event.target.value as ConnectorForm["transport"] })
            }
            className={input}
          >
            {TRANSPORT_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
        {!local && (
          <Field id={`${uid}-url`} text="Adresse du serveur" error={errors.url}>
            {(props) => (
              <input
                {...props}
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://exemple.fr/mcp"
                value={form.url}
                onChange={(event) => set({ url: event.target.value })}
                className={`${input} font-mono`}
              />
            )}
          </Field>
        )}
        {local && (
          <>
            <p
              role="note"
              className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-semibold text-warning"
            >
              Cette commande sera exécutée sur votre ordinateur, avec vos droits. Ne l&apos;ajoutez
              que si vous faites confiance à son auteur.
            </p>
            <Field id={`${uid}-command`} text="Commande locale" error={errors.command}>
              {(props) => (
                <input
                  {...props}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="npx -y @exemple/serveur"
                  value={form.command}
                  onChange={(event) => set({ command: event.target.value })}
                  className={`${input} font-mono`}
                />
              )}
            </Field>
          </>
        )}
      </fieldset>

      {errors.form && (
        <p role="alert" className="text-sm font-medium text-danger">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={adding || undefined} className={primary}>
          {adding ? "En attente de votre accord…" : "Ajouter à Claude Code"}
        </button>
        <button type="button" onClick={onCancel} disabled={adding} className={quiet}>
          Annuler
        </button>
      </div>
      <p role="status" className={adding ? "text-sm font-semibold text-warning" : "sr-only"}>
        {adding ? "Confirmez l'ajout sur votre ordinateur." : ""}
      </p>
    </form>
  );
}
