import type { ConnectorSearchOutcome } from "../application/connector-search-api";
import type { ConnectorSuggestion } from "../domain/connector-registry";

// Modèle de vue de « Chercher un connecteur » (#195) : les états de la recherche dans le registre
// officiel MCP et ce qu'ils affichent. Pur : aucun React. Tout ce qui vient du registre est du texte
// non fiable, rendu tel quel par le composant.

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 80;

export const UNVERIFIED_NOTICE = "non vérifié par Open Space";
const UNAVAILABLE = "Le registre ne répond pas : collez l'adresse du serveur à la place.";
const NO_RESULT = "Aucun connecteur trouvé. Collez l'adresse du serveur à la place.";

/** Requête à envoyer : rognée et bornée ; `null` en dessous du minimum (aucune recherche). */
export function normalizeSearchQuery(raw: string): string | null {
  const query = raw.trim().slice(0, SEARCH_MAX_LENGTH).trim();
  return query.length < SEARCH_MIN_LENGTH ? null : query;
}

export type ConnectorSearchState =
  | { readonly phase: "idle" }
  | { readonly phase: "loading"; readonly query: string }
  | {
      readonly phase: "results";
      readonly query: string;
      readonly suggestions: readonly ConnectorSuggestion[];
    }
  | { readonly phase: "unavailable"; readonly query: string };

export const EMPTY_SEARCH_STATE: ConnectorSearchState = { phase: "idle" };

export type ConnectorSearchAction =
  | { readonly type: "searching"; readonly query: string }
  | { readonly type: "answered"; readonly query: string; readonly outcome: ConnectorSearchOutcome }
  | { readonly type: "cleared" };

/**
 * Une réponse n'est retenue que si elle répond à la recherche en cours : une réponse tardive pour une
 * ancienne requête (ou après l'effacement du champ) est ignorée.
 */
export function connectorSearchReducer(
  state: ConnectorSearchState,
  action: ConnectorSearchAction,
): ConnectorSearchState {
  switch (action.type) {
    case "searching":
      return { phase: "loading", query: action.query };
    case "cleared":
      return EMPTY_SEARCH_STATE;
    case "answered": {
      if (state.phase !== "loading" || state.query !== action.query) return state;
      return action.outcome.status === "ok"
        ? { phase: "results", query: action.query, suggestions: action.outcome.suggestions }
        : { phase: "unavailable", query: action.query };
    }
  }
}

/** Le registre ne fait que PRÉREMPLIR « Ajouter un connecteur » (#290) : l'ajout passe par Claude Code. */
export interface SuggestionAction {
  readonly kind: "prefill";
  readonly label: string;
}

export interface SuggestionItem {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly kindLabel: string;
  readonly notice: string;
  readonly hint: string | null;
  /** `null` : pas de bouton (installation locale). */
  readonly action: SuggestionAction | null;
  readonly suggestion: ConnectorSuggestion;
}

export interface ConnectorSearchView {
  /** Annoncé dans une région `role="status"` ; `null` : rien à annoncer. */
  readonly statusText: string | null;
  /** Message affiché (aucun résultat, registre indisponible) ; `null` sinon. */
  readonly message: string | null;
  readonly items: readonly SuggestionItem[];
}

/** En-tête à indiquer quand le bridge demande la clé (le nom a déjà été validé par le domaine). */
export function keyHeaderNotice(headerName: string): string {
  return `Au moment de saisir la clé sur votre ordinateur, indiquez l'en-tête : ${headerName}`;
}

function itemOf(suggestion: ConnectorSuggestion, index: number): SuggestionItem {
  const base = {
    key: `${index}-${suggestion.name}`,
    name: suggestion.name,
    description: suggestion.description,
    notice: UNVERIFIED_NOTICE,
    suggestion,
  };
  const label = `Préremplir ${suggestion.name}`;
  switch (suggestion.kind) {
    case "connectable":
      return {
        ...base,
        kindLabel: "Connexion directe",
        hint: null,
        action: { kind: "prefill", label },
      };
    case "key_required":
      return {
        ...base,
        kindLabel: "Demande une clé d'accès",
        hint: `La clé se saisit sur votre ordinateur, jamais dans cette page. ${keyHeaderNotice(suggestion.headerName)}`,
        action: { kind: "prefill", label },
      };
    case "local_install":
      return {
        ...base,
        kindLabel: "Installation locale",
        hint: "Saisissez la commande dans « Ajouter un connecteur » (programme local) : elle s'exécute sur votre ordinateur.",
        action: null,
      };
  }
}

export function connectorSearchView(state: ConnectorSearchState): ConnectorSearchView {
  switch (state.phase) {
    case "idle":
      return { statusText: null, message: null, items: [] };
    case "loading":
      return { statusText: "Recherche en cours…", message: null, items: [] };
    case "unavailable":
      return { statusText: UNAVAILABLE, message: UNAVAILABLE, items: [] };
    case "results": {
      const count = state.suggestions.length;
      if (count === 0) return { statusText: NO_RESULT, message: NO_RESULT, items: [] };
      return {
        statusText: count === 1 ? "1 résultat." : `${count} résultats.`,
        message: null,
        items: state.suggestions.map(itemOf),
      };
    }
  }
}
