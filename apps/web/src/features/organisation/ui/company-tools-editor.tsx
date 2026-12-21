"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BROWSER_TOOL_ID, type ToolRef } from "../domain/tool";
import {
  TOOLS_TEXT,
  companyToolsView,
  formErrorsOfFailure,
  removalPrompt,
  type ToolLinks,
} from "./company-tools-view";
import { PlusIcon } from "@/shared/ui/icons";
import { EMPTY_PLUGIN_FORM, validatePluginForm, type PluginForm } from "./plugin-form-view";
import { CONNECTORS_TEXT } from "./claude-connectors-view";
import type { ClaudeConnectorsAccess } from "./claude-connectors-access";
import { ClaudeConnectorsSection } from "./claude-connectors-section";
import type { ClaudeDesktopImportAccess, ClaudeImportAccess } from "./claude-import-access";
import { ClaudeImportSection } from "./claude-import-section";
import type { ToolLinkView } from "./tool-link-view";
import { ToolBadge, ToolSwitch } from "./tool-switch";
import {
  Field,
  focusFirst,
  input,
  primary,
  quiet,
  secondary,
  type AddTool,
} from "./tool-form-parts";
import type { ConnectorSearchApi } from "../application/connector-search-api";

const PLUGIN_FIELDS = ["name", "path"] as const;

export type { AddTool };
/** Retire l'outil ; rend le message d'un refus, `null` si c'est fait. */
export type RemoveTool = (toolId: string) => Promise<string | null>;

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

/** Couleur du statut de liaison selon son ton (contraste AA sur fond blanc). */
const STATUS_TONES = {
  ok: "text-[#065F46]",
  warning: "text-[#78350F]",
  error: "text-[#B91C1C]",
  neutral: "text-[#5B5A66]",
} as const;

type Section = "plugins" | "browser";

/** `key` change à chaque ouverture : le formulaire est remonté, il ne garde pas la saisie précédente. */
type Adding = { kind: "plugin"; key: number } | null;

/**
 * Outils de l'entreprise (#118), partagés par les réglages de l'entreprise (écritures par l'API) et
 * l'étape « 3 · Outils » de la création (liste locale, envoyée avec le modèle) : les connecteurs de
 * Claude Code (#290, lus sur l'ordinateur, absents à la création), les plugins locaux et le navigateur.
 * Aucun secret n'est saisi : les identifiants restent sur l'ordinateur.
 */
export function CompanyToolsEditor({
  tools,
  links,
  onLink,
  onAdd,
  onRemove,
  claudeConnectors,
  connectorSearch,
  confirmRemoval = false,
  claudeImport,
  claudeDesktopImport,
}: {
  tools: readonly ToolRef[];
  /** Liaison des outils à l'ordinateur (réglages) ; absente à la création : aucun statut. */
  links?: ToolLinks;
  /** DEMANDE de liaison d'un outil ; rend un message si elle n'est pas partie, `null` sinon. */
  onLink?: (tool: ToolRef) => string | null;
  onAdd: AddTool;
  onRemove: RemoveTool;
  /**
   * Connecteurs de Claude Code (#290), fournis par la composition. Absent (création de l'entreprise) :
   * une note renvoie aux réglages, les connecteurs n'étant pas ceux de l'entreprise.
   */
  claudeConnectors?: ClaudeConnectorsAccess;
  /** Recherche dans le registre officiel MCP (#195) : préremplit « Ajouter un connecteur ». */
  connectorSearch?: ConnectorSearchApi;
  /** Réglages : couper l'interrupteur d'un outil demande d'abord confirmation (la liste locale de la création, non). */
  confirmRemoval?: boolean;
  /** « Importer depuis Claude » (#148) : absent, aucun bouton ; le bouton n'apparaît que si `available`. */
  claudeImport?: ClaudeImportAccess;
  /** Connecteurs de Claude Desktop (#359) : réglages seulement ; absent à la création de l'entreprise. */
  claudeDesktopImport?: ClaudeDesktopImportAccess;
}) {
  const uid = useId();
  const view = companyToolsView({ tools, links });
  const [adding, setAdding] = useState<Adding>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pluginButton = useRef<HTMLButtonElement>(null);
  const openings = useRef(0);
  const [confirming, setConfirming] = useState<string | null>(null);

  /** Le formulaire disparaît : le focus revient à « Ajouter un plugin ». */
  const closeForm = () => {
    setAdding(null);
    queueMicrotask(() => pluginButton.current?.focus());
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
    if (failure === null) closeForm();
    return failure;
  };

  const openPluginForm = () => {
    openings.current += 1;
    setAdding({ kind: "plugin", key: openings.current });
  };

  return (
    <div className="flex flex-col gap-6 text-left">
      <p className="text-sm text-[#3F3E4A]">{TOOLS_TEXT.credentials}</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      {claudeConnectors ? (
        <ClaudeConnectorsSection access={claudeConnectors} search={connectorSearch} />
      ) : (
        <section aria-labelledby={`${uid}-connectors`} className="flex flex-col gap-3">
          <h3 id={`${uid}-connectors`} className="text-lg font-bold">
            Connecteurs
          </h3>
          <p className="text-sm text-[#5B5A66]">{CONNECTORS_TEXT.afterCreation}</p>
        </section>
      )}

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
          <PluginFormPanel key={adding.key} existing={tools} onAdd={add} onCancel={closeForm} />
        ) : (
          <div>
            <button
              ref={pluginButton}
              type="button"
              disabled={pending}
              onClick={openPluginForm}
              className={`${secondary} flex items-center gap-2`}
            >
              <PlusIcon className="size-4" />
              Ajouter un plugin
            </button>
          </div>
        )}
        {claudeImport && (
          <ClaudeImportSection
            access={claudeImport}
            existing={tools}
            target={{ add: onAdd }}
            disabled={pending}
            claudeDesktopAccess={claudeDesktopImport}
          />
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
        Retirer un plugin ou le navigateur de l&apos;entreprise le retire aussi des bureaux et des
        agents qui le choisissaient.
      </p>
    </div>
  );
}
