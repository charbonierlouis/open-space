"use client";

import { useEffect, useId, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { BuildingIcon } from "@/shared/ui/icons";
import { ModalWindow } from "@/shared/ui/modal-window";
import type { ProjectCatalogue } from "../application/project-catalogue";
import type { CompanyTemplateView } from "../application/company-template-api";
import type { ToolRef } from "../domain/tool";
import type { ClaudeImportAccess } from "./claude-import-access";
import { LinkFeaturedAfterCreation } from "../application/link-featured-after-creation";
import type { ToolLinkBridge } from "../application/tool-link-bridge";
import { ConnectFeaturedConnector } from "../application/connect-featured-connector";
import { addTool } from "../domain/tool";
import { err, ok } from "../domain/result";
import { CompanyToolsEditor } from "./company-tools-editor";
import { connectOutcomeMessage } from "./company-tools-view";
import { composeCompanyTemplates } from "./compose-company-template";
import { useCompany } from "./company-provider";
import { useOrganisation } from "./organisation-provider";
import {
  TEMPLATE_TEXT,
  countSummary,
  projectChoiceFor,
  previewView,
  shouldOfferTemplate,
  templateSteps,
  templateSummary,
  type TemplateStep,
} from "./company-template-view";
import { useProjectList } from "./use-project-list";

const EMPTY = "empty";

const select = `min-h-11 w-full rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm text-[#1C1B22] ${FOCUS_RING}`;

function Card({
  name,
  checked,
  onSelect,
  icon,
  title,
  text,
  summary,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  icon: string;
  title: string;
  text: string;
  summary?: string;
}) {
  return (
    <label
      className={`relative flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#4F46E5] ${
        checked ? "border-[#4F46E5] bg-[#EEF2FF]" : "border-[#D4D4DE] bg-white"
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      <span aria-hidden="true" className="text-2xl">
        {icon}
      </span>
      <span className="text-base font-bold">{title}</span>
      <span className="text-sm text-[#3F3E4A]">{text}</span>
      {summary && <span className="text-xs font-semibold text-[#4338CA]">{summary}</span>}
    </label>
  );
}

function TemplateWindow({
  catalogue,
  linked,
  claudeImport,
  link,
  onClose,
}: {
  catalogue: ProjectCatalogue | null;
  linked: boolean;
  claudeImport?: ClaudeImportAccess;
  link?: ToolLinkBridge["link"];
  onClose: () => void;
}) {
  const { reload } = useOrganisation();
  const { state } = useCompany();
  const [api] = useState(composeCompanyTemplates);
  const { list } = useProjectList(catalogue, linked);
  const [templates, setTemplates] = useState<CompanyTemplateView[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [step, setStep] = useState<TemplateStep>("pick");
  const [tools, setTools] = useState<readonly ToolRef[]>([]);
  const [projects, setProjects] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groupId = useId();
  const projectSelect = projectChoiceFor({
    linked,
    names: list.status === "listed" ? list.names : [],
    listStatus: list.status,
  });

  useEffect(() => {
    let current = true;
    void api.list().then((result) => {
      if (!current) return;
      if (result.ok) setTemplates(result.value);
      else setLoadFailed(true);
    });
    return () => {
      current = false;
    };
  }, [api]);

  const selected = choice ?? templates?.[0]?.id ?? EMPTY;
  const template = selected === EMPTY ? null : (templates?.find((t) => t.id === selected) ?? null);
  const companyName = state.status === "ready" ? state.company.name : "";

  const create = async () => {
    if (!template) return;
    const preview = previewView(template, projects, submitting);
    if (!preview.canCreate) return;
    setSubmitting(true);
    setError(null);
    const result = await api.apply(template.id, preview.projects, tools);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error.kind === "rejected" ? result.error.message : TEMPLATE_TEXT.failure);
      return;
    }
    // Entreprise créée : les connecteurs proposés partent vers leur connexion si l'ordinateur est relié.
    if (link) new LinkFeaturedAfterCreation({ link }).execute(tools, linked);
    reload();
    onClose();
  };

  const preview = template ? previewView(template, projects, submitting) : null;

  return (
    <ModalWindow
      wide
      title={TEMPLATE_TEXT.title}
      subtitle={TEMPLATE_TEXT.subtitle}
      icon={<BuildingIcon />}
      iconClassName="bg-[#E0E7FF] text-[#4338CA]"
      onClose={onClose}
      closeBlockedReason={submitting ? "Création de l'entreprise en cours" : undefined}
    >
      {template && (
        <ol aria-label="Étapes de la création" className="mb-4 flex flex-wrap gap-2 text-sm">
          {templateSteps(step).map((item) => (
            <li
              key={item.number}
              aria-current={item.state === "current" ? "step" : undefined}
              className={`rounded-full px-3 py-1 font-bold ${
                item.state === "current"
                  ? "bg-[#4F46E5] text-white"
                  : item.state === "done"
                    ? "bg-[#E0E7FF] text-[#3730A3]"
                    : "bg-zinc-100 text-[#3F3E4A]"
              }`}
            >
              {item.number} · {item.label}
              {item.state === "done" && <span className="sr-only"> (terminée)</span>}
            </li>
          ))}
        </ol>
      )}
      {step === "pick" || !template || !preview ? (
        <div className="flex flex-col gap-4">
          {loadFailed && (
            <p role="alert" className="text-sm font-semibold text-[#991B1B]">
              {TEMPLATE_TEXT.loadFailure}
            </p>
          )}
          <div
            role="radiogroup"
            aria-label={TEMPLATE_TEXT.groupLabel}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {(templates ?? []).map((t) => (
              <Card
                key={t.id}
                name={groupId}
                checked={selected === t.id}
                onSelect={() => setChoice(t.id)}
                icon={t.icon}
                title={t.name}
                text={t.description}
                summary={templateSummary(t)}
              />
            ))}
            <Card
              name={groupId}
              checked={selected === EMPTY}
              onSelect={() => setChoice(EMPTY)}
              icon="🏢"
              title={TEMPLATE_TEXT.emptyCompany}
              text={TEMPLATE_TEXT.emptyCompanyHint}
            />
          </div>
          <button
            type="button"
            onClick={() => (template ? setStep("preview") : onClose())}
            className={`h-12 rounded-2xl bg-[#4F46E5] px-6 text-base font-bold text-white hover:bg-[#4338CA] ${FOCUS_RING}`}
          >
            {template ? TEMPLATE_TEXT.continue : "Commencer avec une entreprise vide"}
          </button>
        </div>
      ) : step === "tools" ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-[#3F3E4A]">{TEMPLATE_TEXT.toolsIntro}</p>
          <CompanyToolsEditor
            tools={tools}
            onConnect={async (connector) => {
              // Création : le connecteur rejoint la liste locale ; sa liaison attend la création.
              const connect = new ConnectFeaturedConnector(
                {
                  add: async (draft) => {
                    const added = addTool(tools, draft);
                    if (!added.ok) {
                      const { code, message } = added.error;
                      return err({ kind: "rejected", code, message });
                    }
                    setTools((current) => [...current, added.value]);
                    return ok(added.value);
                  },
                },
                { link: () => false },
              );
              return connectOutcomeMessage(await connect.execute(connector), false);
            }}
            claudeImport={claudeImport}
            onAdd={async (_draft, tool) => {
              setTools((current) => [...current, tool]);
              return null;
            }}
            onRemove={async (toolId) => {
              setTools((current) => current.filter((tool) => tool.id !== toolId));
              return null;
            }}
          />
          <p role="alert" className="min-h-5 text-sm font-semibold text-[#991B1B]">
            {error}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void create()}
              disabled={!preview.canCreate}
              className={`h-12 rounded-2xl bg-[#4F46E5] px-6 text-base font-bold text-white enabled:hover:bg-[#4338CA] disabled:opacity-60 ${FOCUS_RING}`}
            >
              {submitting ? TEMPLATE_TEXT.creating : TEMPLATE_TEXT.create}
            </button>
            <button
              type="button"
              onClick={() => setStep("preview")}
              disabled={submitting}
              className={`min-h-11 rounded-xl px-3 text-sm font-bold text-[#4338CA] underline ${FOCUS_RING}`}
            >
              {TEMPLATE_TEXT.toolsBack}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-base font-bold">
            {companyName} · {template.name}{" "}
            <span className="text-sm font-semibold text-[#4338CA]">
              (
              {countSummary(
                template.offices.length,
                template.offices.reduce((n, o) => n + o.agents.length, 0),
              )}
              )
            </span>
          </p>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {template.offices.map((office) => {
              const fieldId = `${groupId}-${office.key}`;
              return (
                <li key={office.key} className="flex flex-col gap-2 rounded-2xl border p-4">
                  <h3 className="text-base font-bold">{office.name}</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {office.agents.map((agent) => (
                      <li key={agent.profileId} className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-3 shrink-0 rounded-full"
                          style={{ backgroundColor: agent.color }}
                        />
                        <span className="font-semibold">{agent.name}</span>
                        <span className="text-[#5B5A66]">{agent.role}</span>
                      </li>
                    ))}
                  </ul>
                  <label htmlFor={fieldId} className="text-sm font-bold">
                    {TEMPLATE_TEXT.projectLabel}
                  </label>
                  <select
                    id={fieldId}
                    value={projects[office.key] ?? ""}
                    onChange={(event) =>
                      setProjects((current) => ({ ...current, [office.key]: event.target.value }))
                    }
                    disabled={projectSelect.disabled}
                    aria-describedby={`${groupId}-project-hint`}
                    className={select}
                  >
                    {projectSelect.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>
          <p id={`${groupId}-project-hint`} className="text-sm text-[#3F3E4A]">
            {projectSelect.hint ?? TEMPLATE_TEXT.laterHint}
          </p>
          <p role="alert" className="min-h-5 text-sm font-semibold text-[#991B1B]">
            {error}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setStep("tools")}
              disabled={!preview.canCreate}
              className={`h-12 rounded-2xl bg-[#4F46E5] px-6 text-base font-bold text-white enabled:hover:bg-[#4338CA] disabled:opacity-60 ${FOCUS_RING}`}
            >
              {TEMPLATE_TEXT.toolsContinue}
            </button>
            <button
              type="button"
              onClick={() => setStep("pick")}
              disabled={submitting}
              className={`min-h-11 rounded-xl px-3 text-sm font-bold text-[#4338CA] underline ${FOCUS_RING}`}
            >
              {TEMPLATE_TEXT.change}
            </button>
          </div>
        </div>
      )}
    </ModalWindow>
  );
}

/**
 * Écran « Que voulez-vous faire avec votre équipe ? » (#85) : après « Votre entreprise est prête »,
 * tant que l'entreprise n'a aucun bureau standard. Fermé (Échap, « Entreprise vide »), il revient au
 * prochain chargement tant qu'aucun bureau n'existe.
 */
export function CompanyTemplateDialog({
  catalogue,
  linked,
  claudeImport,
  link,
}: {
  catalogue: ProjectCatalogue | null;
  linked: boolean;
  /** Demande de liaison d'un outil (bridge), pour connecter les connecteurs proposés après la création. */
  link?: ToolLinkBridge["link"];
  /** « Importer depuis mon Claude » (#148) à l'étape « 3 · Outils », fourni par la composition. */
  claudeImport?: ClaudeImportAccess;
}) {
  const { state } = useCompany();
  const { status, offices } = useOrganisation();
  const [dismissed, setDismissed] = useState(false);
  const offer = shouldOfferTemplate({
    companyReady: state.status === "ready",
    welcomePending: state.status === "ready" && state.welcome !== null,
    officesLoaded: status === "ready",
    hasStandardOffice: offices.some((office) => office.kind === "standard"),
    dismissed,
  });
  if (!offer) return null;
  return (
    <TemplateWindow
      catalogue={catalogue}
      linked={linked}
      claudeImport={claudeImport}
      link={link}
      onClose={() => setDismissed(true)}
    />
  );
}
