"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon } from "@/shared/ui/icons";
import {
  FEATURED_CONNECTORS,
  featuredConnectorId,
  isFeaturedTool,
  type FeaturedConnector,
} from "../domain/catalogue/featured-connectors";
import { BROWSER_TOOL_ID, type ToolDraft, type ToolRef } from "../domain/tool";
import {
  TOOLS_TEXT,
  companyToolsView,
  formErrorsOfFailure,
  removalPrompt,
  type FeaturedRowView,
  type ToolLinks,
  type ToolFailureView,
} from "./company-tools-view";
import {
  CONNECTION_MODES,
  EMPTY_CONNECTOR_FORM,
  EMPTY_PLUGIN_FORM,
  connectorFieldsFor,
  oauthUpdateNotice,
  validateConnectorForm,
  validatePluginForm,
  type ConnectorForm,
  type PluginForm,
} from "./connector-form-view";
import { useAssistantVersion } from "./assistant-restriction-context";
import type { ClaudeImportAccess } from "./claude-import-access";
import { ClaudeImportSection } from "./claude-import-section";
import type { ToolLinkView } from "./tool-link-view";
import { ToolBadge, ToolSwitch } from "./tool-switch";

const CONNECTOR_FIELDS = ["name", "url", "command", "args"] as const;
const PLUGIN_FIELDS = ["name", "path"] as const;

/** Met le focus sur le premier champ en erreur (dans l'ordre du formulaire). */
function focusFirst(uid: string, fields: readonly string[], errors: object) {
  const first = fields.find((field) => (errors as Record<string, string | undefined>)[field]);
  if (first) document.getElementById(`${uid}-${first}`)?.focus();
}

const input =
  "min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-red-600 " +
  FOCUS_RING;
const label = "mb-1.5 block text-sm font-bold";
const errorText = "mt-1 text-sm text-red-700";
const secondary = `min-h-11 rounded-xl bg-[#EEF2FF] px-4 py-2 text-sm font-bold text-[#4338CA] hover:bg-[#E0E7FF] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const quiet = `min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-[#1C1B22] hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

/** Écrit l'outil (API, ou liste locale de la création) ; rend le refus (message, champ visé), `null` si c'est fait. */
export type AddTool = (draft: ToolDraft, tool: ToolRef) => Promise<ToolFailureView | null>;
/** « Connecter » un connecteur proposé ; rend le message d'un refus, `null` si c'est parti. */
export type ConnectTool = (
  connector: FeaturedConnector,
  existing?: ToolRef,
) => Promise<string | null>;
/** Retire l'outil ; rend le message d'un refus, `null` si c'est fait. */
export type RemoveTool = (toolId: string) => Promise<string | null>;

function Field({
  id,
  text,
  error,
  children,
}: {
  id: string;
  text: string;
  error?: string;
  children: (props: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? `${id}-err` : undefined,
      })}
      <p id={`${id}-err`} role="alert" className={error ? errorText : "sr-only"}>
        {error}
      </p>
    </div>
  );
}

function ConnectorFormPanel({
  existing,
  initial,
  onAdd,
  onCancel,
}: {
  existing: readonly ToolRef[];
  initial: ConnectorForm;
  onAdd: AddTool;
  onCancel: () => void;
}) {
  const uid = useId();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<
    Partial<Record<"name" | "url" | "command" | "args" | "form", string>>
  >({});
  const [pending, setPending] = useState(false);
  const fields = connectorFieldsFor(form.mode);
  const mode = CONNECTION_MODES.find((choice) => choice.value === form.mode)!;
  const oauthNotice = oauthUpdateNotice(form.mode, useAssistantVersion());
  const set = (patch: Partial<ConnectorForm>) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const result = validateConnectorForm(existing, form);
    if (!result.ok) {
      setErrors(result.errors);
      focusFirst(uid, CONNECTOR_FIELDS, result.errors);
      return;
    }
    setErrors({});
    setPending(true);
    const failure = await onAdd(result.draft, result.tool);
    setPending(false);
    if (failure) {
      const refused = formErrorsOfFailure(failure, CONNECTOR_FIELDS);
      setErrors(refused);
      // Le fieldset vient d'être réactivé : le champ visé peut recevoir le focus au prochain rendu.
      queueMicrotask(() => focusFirst(uid, CONNECTOR_FIELDS, refused));
    }
  };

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
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <Field id={`${uid}-name`} text="Nom du connecteur" error={errors.name}>
          {(props) => (
            <input
              {...props}
              type="text"
              autoComplete="off"
              autoFocus
              value={form.name}
              onChange={(event) => set({ name: event.target.value })}
              className={input}
            />
          )}
        </Field>
        <fieldset className="min-w-0 border-0 p-0">
          <legend className={label}>Mode de connexion</legend>
          <div className="flex flex-col gap-2">
            {CONNECTION_MODES.map((choice) => (
              <label
                key={choice.value}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-[#D4D4DE] bg-white p-3 has-checked:border-[#4F46E5] has-checked:bg-[#EEF2FF] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#4F46E5]"
              >
                <input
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
        {fields.includes("url") && (
          <Field id={`${uid}-url`} text="Adresse du serveur MCP" error={errors.url}>
            {(props) => (
              <input
                {...props}
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://…"
                value={form.url}
                onChange={(event) => set({ url: event.target.value })}
                className={input}
              />
            )}
          </Field>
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
        <p className="text-sm text-[#5B5A66]">{TOOLS_TEXT.credentials}</p>
      </fieldset>
      {errors.form && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Ajout…" : "Ajouter le connecteur"}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className={quiet}>
          Annuler
        </button>
      </div>
    </form>
  );
}

function PluginFormPanel({
  existing,
  onAdd,
  onCancel,
}: {
  existing: readonly ToolRef[];
  onAdd: AddTool;
  onCancel: () => void;
}) {
  const uid = useId();
  const [form, setForm] = useState<PluginForm>(EMPTY_PLUGIN_FORM);
  const [errors, setErrors] = useState<Partial<Record<"name" | "path" | "form", string>>>({});
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const result = validatePluginForm(existing, form);
    if (!result.ok) {
      setErrors(result.errors);
      focusFirst(uid, PLUGIN_FIELDS, result.errors);
      return;
    }
    setErrors({});
    setPending(true);
    const failure = await onAdd(result.draft, result.tool);
    setPending(false);
    if (failure) {
      const refused = formErrorsOfFailure(failure, PLUGIN_FIELDS);
      setErrors(refused);
      queueMicrotask(() => focusFirst(uid, PLUGIN_FIELDS, refused));
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      aria-label="Ajouter un plugin"
      className="flex flex-col gap-4 rounded-2xl bg-[#F4F4F8] p-4"
    >
      <h4 className="text-base font-bold">Ajouter un plugin local</h4>
      <p
        role="note"
        className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-semibold text-[#78350F]"
      >
        {TOOLS_TEXT.pluginWarning}
      </p>
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <Field id={`${uid}-name`} text="Nom du plugin" error={errors.name}>
          {(props) => (
            <input
              {...props}
              type="text"
              autoComplete="off"
              autoFocus
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className={input}
            />
          )}
        </Field>
        <Field id={`${uid}-path`} text="Chemin du plugin (relatif)" error={errors.path}>
          {(props) => (
            <input
              {...props}
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="plugins/mon-plugin"
              value={form.path}
              onChange={(event) => setForm({ ...form, path: event.target.value })}
              className={`${input} font-mono`}
            />
          )}
        </Field>
      </fieldset>
      {errors.form && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Ajout…" : "Ajouter le plugin"}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className={quiet}>
          Annuler
        </button>
      </div>
    </form>
  );
}

function Row({
  initial,
  name,
  detail,
  status,
  link,
  on,
  switchLabel,
  disabled,
  onChange,
  confirmation,
}: {
  initial: string;
  name: string;
  detail: string | null;
  /** Statut en texte libre (navigateur) ou statut de liaison (connecteur, plugin). */
  status?: string | ToolLinkView | null;
  /** Demande de liaison (bouton « Relier ») ; sans lui, le statut n'a pas de bouton. */
  link?: () => void;
  on: boolean;
  switchLabel: string;
  disabled: boolean;
  onChange: (next: boolean) => void;
  /** Confirmation en ligne affichée sous la ligne (retrait). */
  confirmation?: ReactNode;
}) {
  const uid = useId();
  const statusText = typeof status === "object" && status !== null ? status.text : status;
  const statusClass =
    typeof status === "object" && status !== null ? STATUS_TONES[status.tone] : "text-[#78350F]";
  const action = typeof status === "object" && status !== null ? status.action : null;
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-[#D4D4DE] bg-white p-2">
      <div className="flex items-center gap-3">
        <ToolBadge initial={initial} />
        <div className="min-w-0 flex-1">
          <p id={`${uid}-name`} className="truncate text-sm font-bold">
            {name}
          </p>
          {detail && <p className="truncate font-mono text-xs text-[#5B5A66]">{detail}</p>}
          {statusText && (
            <p id={`${uid}-status`} className={`text-xs font-semibold ${statusClass}`}>
              {statusText}
            </p>
          )}
        </div>
        {action && link && (
          <button
            type="button"
            aria-label={action.accessibleLabel}
            aria-describedby={`${uid}-status`}
            disabled={disabled}
            onClick={link}
            className={`${secondary} shrink-0`}
          >
            {action.label}
          </button>
        )}
        <ToolSwitch
          checked={on}
          label={switchLabel}
          onChange={onChange}
          disabled={disabled}
          describedBy={statusText ? `${uid}-status` : undefined}
        />
      </div>
      {confirmation}
    </li>
  );
}

/**
 * Ligne d'un connecteur proposé (#193) : un seul bouton d'état à droite. L'état est annoncé dans une
 * région `role="status"` toujours présente ; pendant la connexion le bouton reste dans la page
 * (`aria-disabled`) pour garder le focus, et si le bouton disparaît le focus passe à la ligne.
 */
function FeaturedRow({
  row,
  pending,
  onAct,
  onRemove,
  confirmation,
}: {
  row: FeaturedRowView;
  pending: boolean;
  onAct: () => void;
  onRemove: () => void;
  confirmation?: ReactNode;
}) {
  const item = useRef<HTMLLIElement>(null);
  const hadFocus = useRef(false);
  const { action } = row;
  useEffect(() => {
    // Le bouton qui avait le focus a disparu (« Connecté ») : le focus reste sur la ligne.
    const node = item.current;
    if (node && hadFocus.current && document.activeElement === document.body) node.focus();
  }, [row.state]);
  const inactive = pending || action?.disabled === true;
  const busy = pending || row.state === "connecting";
  const status = row.statusText ?? "";
  return (
    <li
      ref={item}
      tabIndex={-1}
      onFocusCapture={() => (hadFocus.current = true)}
      onBlurCapture={(event) => {
        if (!item.current?.contains(event.relatedTarget as Node | null)) hadFocus.current = false;
      }}
      className={`flex flex-col gap-2 rounded-2xl border border-[#D4D4DE] bg-white p-2 outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <ToolBadge initial={row.initial} />
        <div className="min-w-40 flex-1">
          <p className="text-sm font-bold">{row.name}</p>
          {row.description && <p className="text-xs text-[#5B5A66]">{row.description}</p>}
          <p role="status" className={`text-xs font-semibold ${STATUS_TONES[row.tone]}`}>
            {status}
          </p>
        </div>
        {(action || pending) && (
          <button
            type="button"
            aria-label={pending ? `Connexion en cours pour ${row.name}` : action?.accessibleLabel}
            aria-disabled={inactive || undefined}
            aria-busy={busy || undefined}
            onClick={() => {
              if (!inactive) onAct();
            }}
            className={`${secondary} shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
          >
            {pending ? "Connexion en cours…" : action?.label}
          </button>
        )}
        {row.canRemove && (
          <button
            type="button"
            aria-label={`Retirer ${row.name}`}
            onClick={onRemove}
            className={`${quiet} shrink-0`}
          >
            Retirer
          </button>
        )}
      </div>
      {confirmation}
    </li>
  );
}

/** Couleur du statut de liaison selon son ton (contraste AA sur fond blanc). */
const STATUS_TONES = {
  ok: "text-[#065F46]",
  warning: "text-[#78350F]",
  error: "text-[#B91C1C]",
  neutral: "text-[#5B5A66]",
} as const;

/** `key` change à chaque ouverture : le formulaire est remonté, il ne garde pas le préremplissage précédent. */
type Section = "connectors" | "plugins" | "browser";

type Adding =
  | { kind: "connector"; initial: ConnectorForm; key: number }
  | { kind: "plugin"; key: number }
  | null;

/**
 * Outils de l'entreprise (#118), partagés par les réglages de l'entreprise (écritures par l'API) et
 * l'étape « 3 · Outils » de la création (liste locale, envoyée avec le modèle) : connecteurs (interrupteur,
 * état « Relié » / « À relier »), connecteurs courants, ajout d'un connecteur ou d'un plugin, navigateur.
 * Aucun secret n'est saisi : les identifiants restent sur l'ordinateur.
 */
export function CompanyToolsEditor({
  tools,
  links,
  onLink,
  onAdd,
  onRemove,
  onConnect,
  linkAfterCreation = false,
  confirmRemoval = false,
  claudeImport,
}: {
  tools: readonly ToolRef[];
  /** Liaison des outils à l'ordinateur (réglages) ; absente à la création : aucun statut. */
  links?: ToolLinks;
  /** DEMANDE de liaison d'un outil ; rend un message si elle n'est pas partie, `null` sinon. */
  onLink?: (tool: ToolRef) => string | null;
  onAdd: AddTool;
  onRemove: RemoveTool;
  /**
   * « Connecter » un connecteur proposé (#193) : ajoute puis demande la liaison. Rend le message à
   * afficher sur la ligne, `null` sinon. `existing` : le connecteur est déjà ajouté (réessai).
   */
  onConnect: ConnectTool;
  /** Création de l'entreprise : l'ordinateur est relié, la connexion partira après la création. */
  linkAfterCreation?: boolean;
  /** Réglages : couper l'interrupteur d'un outil demande d'abord confirmation (la liste locale de la création, non). */
  confirmRemoval?: boolean;
  /** « Importer depuis mon Claude » (#148) : absent, aucun bouton ; le bouton n'apparaît que si `available`. */
  claudeImport?: ClaudeImportAccess;
}) {
  const uid = useId();
  const bridgeVersion = useAssistantVersion();
  const [connecting, setConnecting] = useState<ReadonlySet<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const view = companyToolsView({ tools, links, bridgeVersion, rowErrors, linkAfterCreation });
  const [adding, setAdding] = useState<Adding>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connectorButton = useRef<HTMLButtonElement>(null);
  const pluginButton = useRef<HTMLButtonElement>(null);
  const openings = useRef(0);
  const [confirming, setConfirming] = useState<string | null>(null);

  const closeForm = (to: "connector" | "plugin") => {
    setAdding(null);
    // Le formulaire disparaît : le focus revient au bouton qui l'avait ouvert.
    queueMicrotask(() => (to === "connector" ? connectorButton : pluginButton).current?.focus());
  };

  /** « Relier » : demande au bridge ; la réponse est dans le terminal, le statut suit par `tool.status`. */
  const requestLink = (toolId: string) => {
    const tool = tools.find((candidate) => candidate.id === toolId);
    if (!tool || !onLink) return;
    setError(onLink(tool));
  };

  const run = async (action: () => Promise<string | null>) => {
    setPending(true);
    setError(null);
    const failure = await action();
    setPending(false);
    if (failure) setError(failure);
    return failure === null;
  };

  /** Retire l'outil puis ramène le focus sur le titre de sa section (la ligne a disparu). */
  const remove = async (toolId: string, section: Section) => {
    const done = await run(() => onRemove(toolId));
    if (done) {
      setConfirming(null);
      queueMicrotask(() => document.getElementById(`${uid}-${section}`)?.focus());
    }
  };

  const askRemoval = (toolId: string, name: string, section: Section): ReactNode =>
    confirming === toolId ? (
      <div
        role="group"
        aria-label={`Retirer ${name}`}
        className="flex flex-col gap-2 rounded-xl bg-[#FEF3C7] p-3"
      >
        <p className="text-sm font-semibold text-[#78350F]">{removalPrompt(name)}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            autoFocus
            disabled={pending}
            onClick={() => void remove(toolId, section)}
            className={`${primary} bg-[#B91C1C] hover:bg-[#991B1B]`}
          >
            Retirer
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setConfirming(null);
              queueMicrotask(() => document.getElementById(`${uid}-${section}`)?.focus());
            }}
            className={quiet}
          >
            Annuler
          </button>
        </div>
      </div>
    ) : null;

  /** Interrupteur coupé : confirmation d'abord (réglages), retrait direct sinon. */
  const requestRemoval = (toolId: string, section: Section) =>
    confirmRemoval ? setConfirming(toolId) : void remove(toolId, section);

  const add: AddTool = async (draft, tool) => {
    const failure = await onAdd(draft, tool);
    if (failure === null) closeForm(draft.kind === "plugin" ? "plugin" : "connector");
    return failure;
  };

  const open = (next: { kind: "connector"; initial: ConnectorForm } | { kind: "plugin" }) => {
    openings.current += 1;
    setAdding({ ...next, key: openings.current });
  };

  /** « Connecter » / « Réessayer » : un geste, l'erreur éventuelle s'affiche sur la ligne. */
  const act = async (row: FeaturedRowView) => {
    const connector = FEATURED_CONNECTORS.find((c) => featuredConnectorId(c) === row.id);
    if (!connector) return;
    const mark = (set: (ids: Set<string>) => void) =>
      setConnecting((current) => {
        const next = new Set(current);
        set(next);
        return next;
      });
    mark((ids) => ids.add(row.id));
    setRowErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => id !== row.id)),
    );
    try {
      const failure = await onConnect(
        connector,
        tools.find((tool) => isFeaturedTool(tool, connector)),
      );
      if (failure) setRowErrors((current) => ({ ...current, [row.id]: failure }));
    } finally {
      mark((ids) => ids.delete(row.id));
    }
  };

  return (
    <div className="flex flex-col gap-6 text-left">
      <p className="text-sm text-[#3F3E4A]">{TOOLS_TEXT.credentials}</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      <section aria-labelledby={`${uid}-connectors`} className="flex flex-col gap-3">
        <h3
          id={`${uid}-connectors`}

          tabIndex={-1}
          className="text-lg font-bold"
        >
          Connecteurs
        </h3>
        <ul className="flex flex-col gap-2">
          {view.connectors.map((connector) => (
            <Row
              key={connector.id}
              initial={connector.initial}
              name={connector.name}
              detail={connector.target}
              status={connector.status}
              link={() => requestLink(connector.id)}
              on
              switchLabel={`${connector.name} : activé, désactiver retire le connecteur`}
              disabled={pending}
              onChange={() => requestRemoval(connector.id, "connectors")}
              confirmation={askRemoval(connector.id, connector.name, "connectors")}
            />
          ))}
          {view.featured.map((row) => (
            <FeaturedRow
              key={row.key}
              row={row}
              pending={connecting.has(row.id)}
              onAct={() => void act(row)}
              onRemove={() => requestRemoval(row.id, "connectors")}
              confirmation={askRemoval(row.id, row.name, "connectors")}
            />
          ))}
        </ul>
        {adding?.kind === "connector" ? (
          <ConnectorFormPanel
            key={adding.key}
            existing={tools}
            initial={adding.initial}
            onAdd={add}
            onCancel={() => closeForm("connector")}
          />
        ) : (
          <div>
            <button
              ref={connectorButton}
              type="button"
              disabled={pending}
              onClick={() => open({ kind: "connector", initial: EMPTY_CONNECTOR_FORM })}
              className={`${secondary} flex items-center gap-2`}
            >
              <PlusIcon className="size-4" />
              Ajouter un connecteur
            </button>
          </div>
        )}
        {claudeImport && (
          <ClaudeImportSection
            access={claudeImport}
            existing={tools}
            target={{ add: onAdd }}
            disabled={pending}
          />
        )}
      </section>

      <section aria-labelledby={`${uid}-plugins`} className="flex flex-col gap-3">
        <h3 id={`${uid}-plugins`} tabIndex={-1} className="text-lg font-bold">
          Plugins
        </h3>
        {view.plugins.length === 0 && adding?.kind !== "plugin" && (
          <p className="text-sm text-[#5B5A66]">Aucun plugin pour le moment.</p>
        )}
        <ul className="flex flex-col gap-2">
          {view.plugins.map((plugin) => (
            <Row
              key={plugin.id}
              initial={plugin.initial}
              name={plugin.name}
              detail={plugin.target}
              status={plugin.status}
              link={() => requestLink(plugin.id)}
              on
              switchLabel={`${plugin.name} : activé, désactiver retire le plugin`}
              disabled={pending}
              onChange={() => requestRemoval(plugin.id, "plugins")}
              confirmation={askRemoval(plugin.id, plugin.name, "plugins")}
            />
          ))}
        </ul>
        {adding?.kind === "plugin" ? (
          <PluginFormPanel
            key={adding.key}
            existing={tools}
            onAdd={add}
            onCancel={() => closeForm("plugin")}
          />
        ) : (
          <div>
            <button
              ref={pluginButton}
              type="button"
              disabled={pending}
              onClick={() => open({ kind: "plugin" })}
              className={`${secondary} flex items-center gap-2`}
            >
              <PlusIcon className="size-4" />
              Ajouter un plugin
            </button>
          </div>
        )}
      </section>

      <section aria-labelledby={`${uid}-browser`} className="flex flex-col gap-3">
        <h3 id={`${uid}-browser`} tabIndex={-1} className="text-lg font-bold">
          Navigateur web
        </h3>
        <ul>
          <Row
            initial="N"
            name="Navigateur"
            detail={null}
            status={view.browser.status}
            link={() => requestLink(BROWSER_TOOL_ID)}
            on={view.browser.on}
            switchLabel={`Navigateur : ${view.browser.on ? "activé" : "désactivé"}`}
            disabled={pending}
            onChange={(next) =>
              next
                ? void run(async () => {
                    const failure = await onAdd(
                      { kind: "browser", name: "Navigateur" },
                      { id: BROWSER_TOOL_ID, kind: "browser", name: "Navigateur" },
                    );
                    return failure?.message ?? null;
                  })
                : requestRemoval(BROWSER_TOOL_ID, "browser")
            }
            confirmation={askRemoval(BROWSER_TOOL_ID, "Navigateur", "browser")}
          />
        </ul>
      </section>

      <p className="text-sm text-[#5B5A66]">
        Retirer un outil de l&apos;entreprise le retire aussi des bureaux et des agents qui le
        choisissaient.
      </p>
    </div>
  );
}
