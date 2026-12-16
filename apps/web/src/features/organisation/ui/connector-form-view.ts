import {
  BRIDGE_UPDATE_PROTOCOL_VERSION,
  OAUTH_CONNECTION_PROTOCOL_VERSION,
  type ToolLinkMethod,
} from "@open-space/shared/domain";
import { transportOfAddress } from "../domain/connector-address";
import type { OrganisationError } from "../domain/errors";
import {
  BROWSER_TOOL_ID,
  addTool,
  slugifyToolName,
  type ToolDraft,
  type ToolRef,
} from "../domain/tool";

// Formulaires « Ajouter un connecteur » et « Ajouter un plugin » (#118). Les refus du domaine
// (`addTool`) sont rendus sur le champ concerné. AUCUN secret n'est saisi : « clé d'accès » et « se
// connecter avec le service » ne demandent qu'une adresse (la clé sera demandée sur l'ordinateur, par
// le bridge) ; la commande locale est un programme et ses arguments, sans variable d'environnement.

export type ConnectionMode = "sign-in" | "access-key" | "local-command";

export interface ConnectionModeChoice {
  readonly value: ConnectionMode;
  readonly label: string;
  readonly hint: string;
  /** Avertissement affiché avec le choix (commande locale). */
  readonly warning: string | null;
}

export const CONNECTION_MODES: readonly ConnectionModeChoice[] = [
  {
    value: "sign-in",
    label: "Se connecter avec le service",
    hint: "La liaison se confirme sur votre ordinateur (sans clé si le serveur n'en demande pas).",
    warning: null,
  },
  {
    value: "access-key",
    label: "Clé d'accès",
    hint: "La clé vous sera demandée sur votre ordinateur, jamais ici.",
    warning: null,
  },
  {
    value: "local-command",
    label: "Commande locale (avancé)",
    hint: "Lance un programme de votre ordinateur qui fait office de serveur.",
    warning:
      "Cette commande sera exécutée sur votre ordinateur, avec vos droits. Ne l'ajoutez que si vous faites confiance à son auteur.",
  },
];

/**
 * Choix de mode proposés dans « Avancé » selon le parcours (#194). Avec la détection, « Se connecter
 * avec le service » disparaît : le bridge détecte le besoin d'OAuth ; il reste la détection
 * automatique (par défaut), la clé d'accès et la commande locale. Assistant ancien : les trois modes.
 */
export function connectionModesFor(flow: "detect" | "legacy"): readonly ConnectionModeChoice[] {
  if (flow === "legacy") return CONNECTION_MODES;
  return [
    {
      value: "sign-in",
      label: "Détection automatique",
      hint: "Le type de connexion est détecté à partir de l'adresse (recommandé).",
      warning: null,
    },
    ...CONNECTION_MODES.filter((mode) => mode.value !== "sign-in"),
  ];
}

export interface ConnectorForm {
  readonly name: string;
  readonly mode: ConnectionMode;
  readonly url: string;
  readonly command: string;
  readonly args: string;
}

export const EMPTY_CONNECTOR_FORM: ConnectorForm = {
  name: "",
  mode: "sign-in",
  url: "",
  command: "",
  args: "",
};

export type ConnectorField = "name" | "url" | "command" | "args";

/** Champs affichés selon le mode : jamais de champ de secret. */
export function connectorFieldsFor(mode: ConnectionMode): readonly ConnectorField[] {
  return mode === "local-command" ? ["name", "command", "args"] : ["name", "url"];
}

/** Méthode de liaison envoyée au bridge : « Clé d'accès » interdit OAuth, sinon le serveur décide. */
export function linkMethodFor(mode: ConnectionMode): ToolLinkMethod | undefined {
  return mode === "access-key" ? "access_key" : undefined;
}

export interface OauthUpdateNotice {
  readonly text: string;
  /** `bridge.update` si l'assistant sait se mettre à jour (v13 ou plus), sinon aucune action. */
  readonly action: "bridge.update" | null;
}

/**
 * Repli face à un assistant trop ancien : « Se connecter avec le service » exige la connexion OAuth
 * (v19). La clé d'accès reste utilisable. Version inconnue : rien à signaler.
 */
export function oauthUpdateNotice(
  mode: ConnectionMode,
  negotiatedVersion: number | null,
): OauthUpdateNotice | null {
  if (mode !== "sign-in" || negotiatedVersion === null) return null;
  if (negotiatedVersion >= OAUTH_CONNECTION_PROTOCOL_VERSION) return null;
  return {
    text: "Mettez à jour l'assistant pour vous connecter",
    action: negotiatedVersion >= BRIDGE_UPDATE_PROTOCOL_VERSION ? "bridge.update" : null,
  };
}

/**
 * Le mode de connexion n'est pas mémorisé (`ToolRef` n'a pas de champ pour ça) : on le déduit du
 * transport. « Se connecter » et « clé d'accès » sont indiscernables, d'où « remote ».
 */
export function connectionModeOf(tool: ToolRef): "local-command" | "remote" {
  return tool.transport === "stdio" ? "local-command" : "remote";
}

export interface ConnectorFormErrors {
  readonly name?: string;
  readonly url?: string;
  readonly command?: string;
  readonly args?: string;
  /** Refus qui ne tient à aucun champ (trop d'outils…). */
  readonly form?: string;
}

export type ConnectorFormResult =
  | { readonly ok: true; readonly draft: ToolDraft; readonly tool: ToolRef }
  | { readonly ok: false; readonly errors: ConnectorFormErrors };

function connectorDraft(form: ConnectorForm, transport?: "http" | "sse"): ToolDraft {
  if (form.mode === "local-command") {
    const command = form.command.trim();
    return {
      kind: "connector",
      name: form.name,
      transport: "stdio",
      command: command === "" ? "" : `${command} ${form.args.trim()}`.trim(),
    };
  }
  return {
    kind: "connector",
    name: form.name,
    transport: transport ?? transportOfAddress(form.url),
    url: form.url,
  };
}

const NAME_TAKEN = "Un outil de ce nom existe déjà dans l'entreprise.";
const NAME_UNUSABLE = "Le nom doit contenir au moins une lettre ou un chiffre.";

/** Refus du domaine → champ du formulaire (l'identifiant se déduit du nom : son refus porte sur le nom). */
export function connectorErrorOf(
  error: OrganisationError,
  name: string,
): { field: string; message: string } {
  if (error.code === "tool_exists") return { field: "name", message: NAME_TAKEN };
  if (error.code === "invalid" && error.field === "id") {
    const reserved = slugifyToolName(name) === BROWSER_TOOL_ID;
    return { field: "name", message: reserved ? error.message : NAME_UNUSABLE };
  }
  if ("field" in error && error.field === "tools") {
    return { field: "form", message: error.message };
  }
  return "field" in error
    ? { field: error.field, message: error.message }
    : { field: "form", message: error.message };
}

/** `transport` : celui que le bridge a détecté pour cette adresse (sinon la règle de l'adresse, « /sse »). */
export function validateConnectorForm(
  existing: readonly ToolRef[],
  form: ConnectorForm,
  transport?: "http" | "sse",
): ConnectorFormResult {
  const draft = connectorDraft(form, transport);
  const added = addTool(existing, draft);
  if (added.ok) return { ok: true, draft, tool: added.value };
  const { field, message } = connectorErrorOf(added.error, form.name);
  // Les arguments sont collés à la commande dans le brouillon : si la commande seule passe, le refus vient d'eux.
  if (
    field === "command" &&
    form.mode === "local-command" &&
    form.args.trim() !== "" &&
    addTool(existing, connectorDraft({ ...form, args: "" }, transport)).ok
  ) {
    return { ok: false, errors: { args: message } };
  }
  const known = ["name", "url", "command"].includes(field) ? field : "form";
  return { ok: false, errors: { [known]: message } };
}

export interface PluginForm {
  readonly name: string;
  readonly path: string;
}

export const EMPTY_PLUGIN_FORM: PluginForm = { name: "", path: "" };

export interface PluginFormErrors {
  readonly name?: string;
  readonly path?: string;
  readonly form?: string;
}

export type PluginFormResult =
  | { readonly ok: true; readonly draft: ToolDraft; readonly tool: ToolRef }
  | { readonly ok: false; readonly errors: PluginFormErrors };

export function validatePluginForm(
  existing: readonly ToolRef[],
  form: PluginForm,
): PluginFormResult {
  const draft: ToolDraft = { kind: "plugin", name: form.name, path: form.path };
  const added = addTool(existing, draft);
  if (added.ok) return { ok: true, draft, tool: added.value };
  const { field, message } = connectorErrorOf(added.error, form.name);
  const known = ["name", "path"].includes(field) ? field : "form";
  return { ok: false, errors: { [known]: message } };
}
