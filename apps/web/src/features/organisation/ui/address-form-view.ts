import { TOOL_PROBE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import type { AddressDetection, ProbeRefusal } from "../application/add-connector-by-address";
import type { ConnectionMode } from "./connector-form-view";

// Modèle de vue de « Ajouter un autre connecteur » par adresse (#194) : les états de la saisie
// (saisie, vérification, prêt à connecter, erreur, clé requise) et ce qu'ils affichent. Pur : aucun
// React ; le composant ne fait que le rendre.

/**
 * Parcours de l'ajout : `detect` (l'adresse est sondée par le bridge, v20) ou `legacy` (assistant sans
 * `tools.probe` : le formulaire d'avant, avec le choix du mode dans « Avancé »). Version inconnue
 * (ordinateur non relié) : `detect`, la détection répondra « reliez d'abord votre ordinateur ».
 */
export type AddressFlow = "detect" | "legacy";

export function addressFlowFor(negotiatedVersion: number | null): AddressFlow {
  return negotiatedVersion !== null && negotiatedVersion < TOOL_PROBE_PROTOCOL_VERSION
    ? "legacy"
    : "detect";
}

export type ReadyDetection = Extract<AddressDetection, { kind: "ready" }>;
export type KeyRequiredDetection = Extract<AddressDetection, { kind: "key_required" }>;

export type AddressState =
  | { readonly phase: "input" }
  /** `url` : l'adresse (sans espaces autour) en cours de vérification. */
  | { readonly phase: "checking"; readonly url: string }
  | { readonly phase: "ready"; readonly detection: ReadyDetection }
  | { readonly phase: "error"; readonly reason: ProbeRefusal }
  | { readonly phase: "key_required"; readonly detection: KeyRequiredDetection };

export const EMPTY_ADDRESS_STATE: AddressState = { phase: "input" };

export type AddressAction =
  | { readonly type: "edited" }
  | { readonly type: "checking"; readonly url: string }
  /** `url` : l'adresse que cette détection concerne (le refus n'en porte pas). */
  | { readonly type: "detected"; readonly url: string; readonly detection: AddressDetection };

/**
 * Une détection n'est retenue que si elle répond à la vérification en cours, pour la même adresse :
 * une réponse tardive (adresse modifiée, autre vérification lancée depuis) est ignorée.
 */
export function addressReducer(state: AddressState, action: AddressAction): AddressState {
  switch (action.type) {
    case "edited":
      return { phase: "input" };
    case "checking":
      return { phase: "checking", url: action.url.trim() };
    case "detected": {
      if (state.phase !== "checking" || state.url !== action.url.trim()) return state;
      const { detection } = action;
      if (detection.kind === "ready") return { phase: "ready", detection };
      if (detection.kind === "key_required") return { phase: "key_required", detection };
      return { phase: "error", reason: detection.reason };
    }
  }
}

/** Détection prête pour cette adresse, à réutiliser sans sonder de nouveau (budget limité) ; sinon `null`. */
export function readyDetectionFor(state: AddressState, url: string): ReadyDetection | null {
  return state.phase === "ready" && state.detection.url === url.trim() ? state.detection : null;
}

/** Transport annoncé par le bridge pour cette adresse (prête ou clé requise) ; `undefined` si inconnu ou si l'adresse a changé. */
export function detectedTransportFor(state: AddressState, url: string): "http" | "sse" | undefined {
  return (state.phase === "ready" || state.phase === "key_required") &&
    state.detection.url === url.trim()
    ? state.detection.transport
    : undefined;
}

/** Nom du champ après une détection : le nom proposé, sauf si l'utilisateur a saisi le sien. */
export function nameAfterDetection(input: {
  readonly touched: boolean;
  readonly current: string;
  readonly suggested: string;
}): string {
  return input.touched ? input.current : input.suggested;
}

/** Nom envoyé à « Connecter » : celui du champ s'il est saisi ou rempli, sinon le nom proposé. */
export function connectName(input: {
  readonly touched: boolean;
  readonly current: string;
  readonly suggested: string;
}): string {
  return input.touched || input.current.trim() !== "" ? input.current : input.suggested;
}

const REFUSALS: Readonly<Record<ProbeRefusal, string>> = {
  not_mcp: "Cette adresse répond, mais ce n'est pas un serveur MCP.",
  unreachable: "Impossible de joindre ce serveur. Vérifiez l'adresse, puis réessayez.",
  invalid: "Cette adresse n'est pas valide. Collez l'adresse complète du serveur (https://…).",
  forbidden_address:
    "Cette adresse désigne un réseau privé ou local : elle n'est pas détectée ici. Si c'est voulu, utilisez « Avancé ».",
  rate_limited: "Trop de vérifications d'affilée. Patientez un instant, puis réessayez.",
  not_linked: "Reliez d'abord votre ordinateur pour vérifier cette adresse.",
  timeout: "L'assistant n'a pas répondu à temps. Réessayez.",
  failed: "L'assistant n'a pas pu vérifier cette adresse. Réessayez.",
};

/** Message, en français, rendu sur le champ « Adresse du serveur » quand la détection échoue. */
export function probeRefusalMessage(reason: ProbeRefusal): string {
  return REFUSALS[reason];
}

export interface AddressView {
  /** Annoncé dans une région `role="status"` ; `null` : rien à annoncer. */
  readonly statusText: string | null;
  /** Message rendu sur le champ de l'adresse. */
  readonly error: string | null;
  /** Serveur détecté : domaine affiché et nom proposé (modifiable). */
  readonly ready: { readonly domain: string | null; readonly name: string } | null;
  /** « Avancé » doit être ouvert (clé d'accès requise). */
  readonly advancedOpen: boolean;
  readonly connect: { readonly label: string; readonly disabled: boolean };
}

export function addressView(state: AddressState): AddressView {
  const base: AddressView = {
    statusText: null,
    error: null,
    ready: null,
    advancedOpen: false,
    connect: { label: "Connecter", disabled: false },
  };
  switch (state.phase) {
    case "input":
      return base;
    case "checking":
      return {
        ...base,
        statusText: "Vérification de l'adresse…",
        connect: { label: "Vérification…", disabled: true },
      };
    case "ready": {
      const { domain, name } = state.detection;
      return {
        ...base,
        statusText: domain ? `Serveur détecté : ${domain}.` : "Serveur détecté.",
        ready: { domain, name },
      };
    }
    case "error":
      return { ...base, error: probeRefusalMessage(state.reason) };
    case "key_required":
      return {
        ...base,
        advancedOpen: true,
        statusText:
          "Ce serveur demande une clé d'accès. Elle se saisit sur votre ordinateur, jamais dans cette page.",
      };
  }
}

/**
 * Ce que fait le bouton principal : `detect` sonde l'adresse puis ajoute et lie ; `key` ajoute puis
 * demande la liaison par clé d'accès (saisie sur l'ordinateur) ; `form` est le formulaire d'avant
 * (ajout seul, validé par le domaine).
 */
export interface SubmitPlan {
  readonly kind: "detect" | "key" | "form";
  readonly label: string;
}

export function submitPlanFor(flow: AddressFlow, mode: ConnectionMode): SubmitPlan {
  if (flow === "detect") {
    if (mode === "sign-in") return { kind: "detect", label: "Connecter" };
    if (mode === "access-key") return { kind: "key", label: "Connecter" };
  }
  return { kind: "form", label: "Ajouter le connecteur" };
}
