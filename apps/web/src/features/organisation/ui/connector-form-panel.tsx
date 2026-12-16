"use client";

import { useEffect, useId, useReducer, useRef, useState, type FormEvent } from "react";
import type { AddressConnector, AddressDetection } from "../application/add-connector-by-address";
import type { ConnectorSearchApi } from "../application/connector-search-api";
import { addressDomain } from "../domain/connector-address";
import type { ConnectorSuggestion } from "../domain/connector-registry";
import type { ToolLinkMethod } from "@open-space/shared/domain";
import type { ToolRef } from "../domain/tool";
import {
  EMPTY_ADDRESS_STATE,
  addressFlowFor,
  addressReducer,
  addressView,
  connectName,
  detectedTransportFor,
  nameAfterDetection,
  readyDetectionFor,
  submitPlanFor,
  type KeyRequiredDetection,
  type ReadyDetection,
} from "./address-form-view";
import { ConnectorSearchPanel } from "./connector-search-panel";
import { keyHeaderNotice } from "./connector-search-view";
import { useAssistantVersion } from "./assistant-restriction-context";
import {
  LINK_FAILED,
  TOOLS_TEXT,
  formErrorsOfFailure,
  toolFailureView,
} from "./company-tools-view";
import {
  connectionModesFor,
  connectorErrorOf,
  connectorFieldsFor,
  linkMethodFor,
  oauthUpdateNotice,
  validateConnectorForm,
  type ConnectorForm,
} from "./connector-form-view";
import {
  Field,
  focusFirst,
  input,
  primary,
  quiet,
  secondary,
  type AddTool,
} from "./tool-form-parts";

const CONNECTOR_FIELDS = ["url", "name", "command", "args"] as const;
type FieldName = (typeof CONNECTOR_FIELDS)[number] | "form";

/** Pause après la dernière frappe avant de sonder l'adresse (un collage la sonde tout de suite). */
const DETECT_DELAY_MS = 1_200;

const isConnectorField = (field: string): field is (typeof CONNECTOR_FIELDS)[number] =>
  (CONNECTOR_FIELDS as readonly string[]).includes(field);

/**
 * « Ajouter un autre connecteur » (#194) : un seul champ, l'adresse du serveur. Le bridge détecte le
 * transport, le besoin d'OAuth et le nom (« Vérification… », puis « prêt à connecter ») ; « Connecter »
 * ajoute le connecteur et DEMANDE sa liaison (la confirmation se donne sur l'ordinateur). Les champs
 * techniques (clé d'accès, commande locale, plugin local) sont dans le repli « Avancé », fermé par
 * défaut. Sans détection (assistant ancien, ou création de l'entreprise), c'est le formulaire d'avant,
 * avec le choix du mode de connexion dans « Avancé ».
 */
export function ConnectorFormPanel({
  existing,
  initial,
  byAddress,
  search,
  onAdd,
  onLink,
  onOpenPlugin,
  onDone,
  onCancel,
}: {
  existing: readonly ToolRef[];
  initial: ConnectorForm;
  /** Détection par l'adresse ; absente (création) : le formulaire d'avant. */
  byAddress?: AddressConnector;
  /** Recherche dans le registre officiel MCP (#195) ; absente : pas de champ de recherche. */
  search?: ConnectorSearchApi;
  /** Ajout sans fermer le formulaire : l'écran se ferme par `onDone`. */
  onAdd: AddTool;
  /** DEMANDE de liaison ; rend un message si elle n'est pas partie, `null` sinon. */
  onLink?: (tool: ToolRef, method?: ToolLinkMethod) => string | null;
  onOpenPlugin: () => void;
  /** Le connecteur est ajouté : ferme le formulaire ; le message dit si la liaison n'est pas partie. */
  onDone: (notice: string | null) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const version = useAssistantVersion();
  const flow = byAddress ? addressFlowFor(version) : "legacy";
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [pending, setPending] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Champ à focaliser une fois le rendu fait (le fieldset réactivé, « Avancé » ouvert).
  const [focusRequest, setFocusRequest] = useState<{ readonly id: string } | null>(null);
  const [address, dispatch] = useReducer(addressReducer, EMPTY_ADDRESS_STATE);
  // Adresse la plus récente, pour ne pas appliquer les effets d'une détection périmée au formulaire.
  const latestUrl = useRef(initial.url.trim());
  // Garde de double envoi, synchrone (l'état `pending` n'est lu qu'au rendu suivant).
  const submitting = useRef(false);
  const nameTouched = useRef(false);
  // Le nom vient d'un résultat du registre (et non d'une saisie) : une nouvelle adresse tapée le libère.
  const nameFromRegistry = useRef(false);
  // En-tête de la clé annoncé par le registre, rappelé dans « Avancé » (jusqu'à une nouvelle adresse).
  const [keyHeader, setKeyHeader] = useState<string | null>(null);
  const pasted = useRef(false);

  const plan = submitPlanFor(flow, form.mode);
  const view = addressView(address);
  const modes = connectionModesFor(flow);
  const mode = modes.find((choice) => choice.value === form.mode)!;
  const fields = connectorFieldsFor(form.mode);
  const oauthNotice = flow === "legacy" ? oauthUpdateNotice(form.mode, version) : null;
  const showName = plan.kind !== "detect" || address.phase === "ready";
  const set = (patch: Partial<ConnectorForm>) => setForm((current) => ({ ...current, ...patch }));

  /** La clé d'accès est demandée : « Avancé » s'ouvre sur ce choix, adresse et nom conservés. */
  const openKeyChoice = (detection: KeyRequiredDetection) => {
    setAdvancedOpen(true);
    setForm((current) => ({
      ...current,
      mode: "access-key",
      url: detection.url,
      name: nameAfterDetection({
        touched: nameTouched.current,
        current: current.name,
        suggested: detection.name,
      }),
    }));
  };

  /**
   * Sonde l'adresse ; rend la détection, `null` si l'adresse a changé entre-temps (résultat périmé :
   * le réducteur l'ignore aussi, et ses effets sur le formulaire ne sont pas appliqués).
   */
  const detect = async (url: string): Promise<AddressDetection | null> => {
    dispatch({ type: "checking", url });
    const detection = await byAddress!.detect(url);
    if (latestUrl.current !== url.trim()) return null;
    dispatch({ type: "detected", url, detection });
    if (detection.kind === "ready") {
      setForm((current) => ({
        ...current,
        name: nameAfterDetection({
          touched: nameTouched.current,
          current: current.name,
          suggested: detection.name,
        }),
      }));
    }
    if (detection.kind === "key_required") openKeyChoice(detection);
    return detection;
  };

  // Détection automatique : après une pause de frappe, ou tout de suite après un collage.
  useEffect(() => {
    if (plan.kind !== "detect" || address.phase !== "input") return;
    const delay = pasted.current ? 0 : DETECT_DELAY_MS;
    pasted.current = false;
    if (addressDomain(form.url) === null) return;
    const timer = setTimeout(() => void detect(form.url), delay);
    return () => clearTimeout(timer);
    // `detect` ne dépend que de refs et de `byAddress` : seule une nouvelle adresse relance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.url, address.phase, plan.kind]);

  useEffect(() => {
    if (focusRequest !== null) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  const showErrors = (next: Partial<Record<FieldName, string>>) => {
    setErrors(next);
    // Le fieldset vient d'être réactivé : le champ visé peut recevoir le focus au prochain rendu.
    queueMicrotask(() => focusFirst(uid, CONNECTOR_FIELDS, next));
  };

  /** Formulaire d'avant (commande locale, assistant ancien) ou clé d'accès : validation du domaine, ajout, liaison. */
  const submitForm = async () => {
    const result = validateConnectorForm(existing, form, detectedTransportFor(address, form.url));
    if (!result.ok) {
      setErrors(result.errors);
      focusFirst(uid, CONNECTOR_FIELDS, result.errors);
      return;
    }
    setErrors({});
    setPending(true);
    const failure = await onAdd(result.draft, result.tool);
    setPending(false);
    if (failure) return showErrors(formErrorsOfFailure(failure, CONNECTOR_FIELDS));
    onDone(plan.kind === "key" && onLink ? onLink(result.tool, linkMethodFor(form.mode)) : null);
  };

  /** Détection (si besoin), puis ajout et demande de liaison. */
  const submitDetect = async (target: { url: string; name: string } = form) => {
    setErrors({});
    setPending(true);
    let detection: AddressDetection | null = readyDetectionFor(address, target.url);
    detection ??= await detect(target.url);
    if (detection === null) return setPending(false);
    if (detection.kind === "key_required") {
      setPending(false);
      return setFocusRequest({ id: `${uid}-key` });
    }
    if (detection.kind === "refused") {
      setPending(false);
      return setFocusRequest({ id: `${uid}-url` });
    }
    const ready: ReadyDetection = detection;
    const name = connectName({
      touched: nameTouched.current,
      current: target.name,
      suggested: ready.name,
    });
    const outcome = await byAddress!.connect({
      url: ready.url,
      name,
      existing,
      detection: ready,
    });
    setPending(false);
    switch (outcome.kind) {
      case "connected":
        return onDone(outcome.linkRequested ? null : LINK_FAILED);
      case "rejected": {
        const { field, message } = connectorErrorOf(outcome.error, name);
        return showErrors({ [isConnectorField(field) ? field : "form"]: message });
      }
      case "failed":
        return showErrors(formErrorsOfFailure(toolFailureView(outcome.error), CONNECTOR_FIELDS));
      default:
        return; // `refused` / `key_required` ne peuvent pas suivre une détection prête
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || view.connect.disabled) return;
    submitting.current = true;
    try {
      if (plan.kind === "detect") await submitDetect();
      else await submitForm();
    } finally {
      submitting.current = false;
    }
  };

  /**
   * Un résultat du registre (#195) rejoint le parcours de l'adresse, sans rien contourner : l'adresse
   * et le nom du résultat remplissent le formulaire, puis « Connecter » est enchaîné (détection, qui
   * décide OAuth / ouvert / clé, puis ajout et demande de liaison) : aucune saisie, la confirmation
   * se donne sur l'ordinateur. Clé d'accès : « Avancé » s'ouvre, adresse et transport gardés. Assistant
   * ancien (sans détection) : le formulaire d'avant est seulement prérempli.
   */
  const chooseSuggestion = async (suggestion: ConnectorSuggestion) => {
    if (suggestion.kind === "local_install" || submitting.current) return;
    const { url, name } = suggestion;
    setErrors({});
    latestUrl.current = url.trim();
    nameTouched.current = true;
    nameFromRegistry.current = true;
    setKeyHeader(suggestion.kind === "key_required" ? suggestion.headerName : null);
    if (suggestion.kind === "key_required") {
      setForm((current) => ({ ...current, url, name, mode: "access-key" }));
      if (flow === "detect") {
        // Même état que la détection d'un serveur qui exige une clé : le transport annoncé est gardé.
        const detection: KeyRequiredDetection = {
          kind: "key_required",
          url,
          transport: suggestion.transport,
          name,
        };
        dispatch({ type: "checking", url });
        dispatch({ type: "detected", url, detection });
      }
      setAdvancedOpen(true);
      return setFocusRequest({ id: `${uid}-key` });
    }
    setForm((current) => ({ ...current, url, name, mode: "sign-in" }));
    dispatch({ type: "edited" });
    if (flow !== "detect") return setFocusRequest({ id: `${uid}-url` });
    submitting.current = true;
    try {
      await submitDetect({ url, name });
    } finally {
      submitting.current = false;
    }
  };

  const urlError = view.error ?? errors.url;
  const connectLabel = pending
    ? plan.kind === "form"
      ? "Ajout…"
      : "Connexion…"
    : plan.kind === "detect"
      ? view.connect.label
      : plan.label;

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      aria-label="Ajouter un connecteur"
      className="flex flex-col gap-4 rounded-2xl bg-[#F4F4F8] p-4"
    >
      <h4 className="text-base font-bold">Ajouter un connecteur</h4>
      <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-semibold text-[#78350F]">
        {TOOLS_TEXT.trust}
      </p>
      {search && (
        <ConnectorSearchPanel
          api={search}
          disabled={pending}
          onChoose={(suggestion) => void chooseSuggestion(suggestion)}
        />
      )}
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        {fields.includes("url") && (
          <Field id={`${uid}-url`} text="Adresse du serveur" error={urlError ?? undefined}>
            {(props) => (
              <input
                {...props}
                type="url"
                inputMode="url"
                autoComplete="off"
                autoFocus
                placeholder="https://…"
                value={form.url}
                onPaste={() => (pasted.current = true)}
                onChange={(event) => {
                  set({ url: event.target.value });
                  setErrors((current) => ({ ...current, url: undefined }));
                  latestUrl.current = event.target.value.trim();
                  if (nameFromRegistry.current) {
                    nameFromRegistry.current = false;
                    nameTouched.current = false;
                  }
                  setKeyHeader(null);
                  dispatch({ type: "edited" });
                }}
                className={input}
              />
            )}
          </Field>
        )}
        <p
          role="status"
          className={view.statusText ? "text-sm font-semibold text-[#3F3E4A]" : "sr-only"}
        >
          {view.statusText}
        </p>
        {showName && (
          <Field id={`${uid}-name`} text="Nom du connecteur" error={errors.name}>
            {(props) => (
              <input
                {...props}
                type="text"
                autoComplete="off"
                value={form.name}
                onChange={(event) => {
                  nameTouched.current = true;
                  set({ name: event.target.value });
                }}
                className={input}
              />
            )}
          </Field>
        )}
        <details
          open={advancedOpen}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          className="rounded-xl border border-[#D4D4DE] bg-white p-3"
        >
          <summary className="min-h-11 cursor-pointer rounded-lg py-2 text-sm font-bold text-[#1C1B22] marker:text-[#5B5A66] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]">
            Avancé
          </summary>
          <div className="mt-2 flex flex-col gap-4">
            <fieldset className="min-w-0 border-0 p-0">
              <legend className="mb-1.5 block text-sm font-bold">Mode de connexion</legend>
              <div className="flex flex-col gap-2">
                {modes.map((choice) => (
                  <label
                    key={choice.value}
                    className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-[#D4D4DE] bg-white p-3 has-checked:border-[#4F46E5] has-checked:bg-[#EEF2FF] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#4F46E5]"
                  >
                    <input
                      id={choice.value === "access-key" ? `${uid}-key` : undefined}
                      type="radio"
                      name={`${uid}-mode`}
                      value={choice.value}
                      checked={form.mode === choice.value}
                      onChange={() => set({ mode: choice.value })}
                      className="mt-0.5 size-5 shrink-0 accent-[#4F46E5]"
                    />
                    <span>
                      <span className="block text-sm font-bold">{choice.label}</span>
                      <span className="block text-sm text-[#5B5A66]">{choice.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {keyHeader !== null && form.mode === "access-key" && (
              <p role="note" className="rounded-xl bg-[#EEF2FF] px-3 py-2 text-sm font-semibold">
                {keyHeaderNotice(keyHeader)}
              </p>
            )}
            {oauthNotice && (
              <p
                role="note"
                className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-semibold text-[#78350F]"
              >
                {oauthNotice.text}. La clé d&apos;accès reste utilisable.
              </p>
            )}
            {mode.warning && (
              <p
                role="note"
                className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-semibold text-[#78350F]"
              >
                {mode.warning}
              </p>
            )}
            {fields.includes("command") && (
              <>
                <Field id={`${uid}-command`} text="Commande" error={errors.command}>
                  {(props) => (
                    <input
                      {...props}
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={form.command}
                      onChange={(event) => set({ command: event.target.value })}
                      className={`${input} font-mono`}
                    />
                  )}
                </Field>
                <Field id={`${uid}-args`} text="Arguments (facultatif)" error={errors.args}>
                  {(props) => (
                    <input
                      {...props}
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={form.args}
                      onChange={(event) => set({ args: event.target.value })}
                      className={`${input} font-mono`}
                    />
                  )}
                </Field>
              </>
            )}
            <div>
              <button type="button" onClick={onOpenPlugin} className={secondary}>
                Ajouter un plugin local
              </button>
            </div>
          </div>
        </details>
        <p className="text-sm text-[#5B5A66]">{TOOLS_TEXT.credentials}</p>
      </fieldset>
      {errors.form && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          aria-disabled={view.connect.disabled || undefined}
          className={`${primary} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
        >
          {connectLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className={quiet}>
          Annuler
        </button>
      </div>
    </form>
  );
}
