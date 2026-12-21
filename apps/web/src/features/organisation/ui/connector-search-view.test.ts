import { describe, expect, it } from "vitest";
import type { ConnectorSuggestion } from "../domain/connector-registry";
import {
  EMPTY_SEARCH_STATE,
  SEARCH_MAX_LENGTH,
  UNVERIFIED_NOTICE,
  connectorSearchReducer,
  connectorSearchView,
  keyHeaderNotice,
  normalizeSearchQuery,
  type ConnectorSearchState,
} from "./connector-search-view";

const CONNECTABLE: ConnectorSuggestion = {
  kind: "connectable",
  name: "Notion",
  description: "Pages et bases Notion.",
  url: "https://mcp.notion.example/mcp",
  transport: "http",
};
const KEY: ConnectorSuggestion = {
  kind: "key_required",
  name: "Api Cle",
  description: "Demande une clé.",
  url: "https://cle.example/mcp",
  transport: "sse",
  headerName: "X-Api-Key",
};
const LOCAL: ConnectorSuggestion = {
  kind: "local_install",
  name: "Local",
  description: "Paquet local.",
  packages: [{ registryType: "npm", identifier: "@x/y" }],
};

const searching = (query: string): ConnectorSearchState =>
  connectorSearchReducer(EMPTY_SEARCH_STATE, { type: "searching", query });

describe("requête normalisée", () => {
  it("rogne les espaces ; moins de 2 caractères : pas de recherche", () => {
    expect(normalizeSearchQuery("  notion ")).toBe("notion");
    expect(normalizeSearchQuery("n")).toBeNull();
    expect(normalizeSearchQuery("   ")).toBeNull();
  });

  it("borne la requête à la longueur maximale", () => {
    expect(normalizeSearchQuery("a".repeat(SEARCH_MAX_LENGTH + 20))).toBe(
      "a".repeat(SEARCH_MAX_LENGTH),
    );
  });
});

describe("états de la recherche", () => {
  it("au repos : rien à annoncer ni à lister", () => {
    const view = connectorSearchView(EMPTY_SEARCH_STATE);
    expect(view).toEqual({ statusText: null, message: null, items: [] });
  });

  it("chargement annoncé", () => {
    expect(connectorSearchView(searching("notion")).statusText).toBe("Recherche en cours…");
  });

  it("résultats : nombre annoncé, nom, description, mention « non vérifié par Open Space »", () => {
    const state = connectorSearchReducer(searching("notion"), {
      type: "answered",
      query: "notion",
      outcome: { status: "ok", suggestions: [CONNECTABLE, KEY] },
    });
    const view = connectorSearchView(state);
    expect(view.statusText).toBe("2 résultats.");
    expect(view.items).toHaveLength(2);
    expect(view.items[0]).toMatchObject({
      name: "Notion",
      description: "Pages et bases Notion.",
      notice: UNVERIFIED_NOTICE,
      kindLabel: "Connexion directe",
      action: { kind: "prefill", label: "Préremplir Notion" },
    });
    expect(UNVERIFIED_NOTICE).toBe("non vérifié par Open Space");
    expect(view.items[1]).toMatchObject({
      kindLabel: "Demande une clé d'accès",
      action: { kind: "prefill", label: "Préremplir Api Cle" },
    });
  });

  it("clé d'accès : l'en-tête à indiquer sur l'ordinateur est affiché", () => {
    const state = connectorSearchReducer(searching("cle"), {
      type: "answered",
      query: "cle",
      outcome: { status: "ok", suggestions: [KEY] },
    });
    const [item] = connectorSearchView(state).items;
    expect(item!.hint).toContain("X-Api-Key");
    expect(keyHeaderNotice("X-Api-Key")).toBe(
      "Au moment de saisir la clé sur votre ordinateur, indiquez l'en-tête : X-Api-Key",
    );
  });

  it("un seul résultat : singulier", () => {
    const state = connectorSearchReducer(searching("notion"), {
      type: "answered",
      query: "notion",
      outcome: { status: "ok", suggestions: [CONNECTABLE] },
    });
    expect(connectorSearchView(state).statusText).toBe("1 résultat.");
  });

  it("installation locale : aucun bouton, la commande se saisit dans « Ajouter un connecteur »", () => {
    const state = connectorSearchReducer(searching("local"), {
      type: "answered",
      query: "local",
      outcome: { status: "ok", suggestions: [LOCAL] },
    });
    const [item] = connectorSearchView(state).items;
    expect(item).toMatchObject({ kindLabel: "Installation locale", action: null });
    expect(item!.hint).toBe(
      "Saisissez la commande dans « Ajouter un connecteur » (programme local) : elle s'exécute sur votre ordinateur.",
    );
  });

  it("aucun résultat", () => {
    const state = connectorSearchReducer(searching("zzz"), {
      type: "answered",
      query: "zzz",
      outcome: { status: "ok", suggestions: [] },
    });
    const view = connectorSearchView(state);
    expect(view.items).toEqual([]);
    expect(view.message).toBe("Aucun connecteur trouvé. Collez l'adresse du serveur à la place.");
    expect(view.statusText).toBe(view.message);
  });

  it("registre indisponible : on invite à coller l'adresse", () => {
    const state = connectorSearchReducer(searching("notion"), {
      type: "answered",
      query: "notion",
      outcome: { status: "unavailable" },
    });
    const view = connectorSearchView(state);
    expect(view.message).toBe(
      "Le registre ne répond pas : collez l'adresse du serveur à la place.",
    );
    expect(view.items).toEqual([]);
  });

  it("requête vidée : retour au repos", () => {
    const answered = connectorSearchReducer(searching("notion"), {
      type: "answered",
      query: "notion",
      outcome: { status: "ok", suggestions: [CONNECTABLE] },
    });
    expect(connectorSearchReducer(answered, { type: "cleared" })).toEqual(EMPTY_SEARCH_STATE);
  });
});

describe("réponses périmées", () => {
  it("une réponse pour une ancienne requête n'écrase pas la plus récente", () => {
    const latest = connectorSearchReducer(searching("not"), { type: "searching", query: "notion" });
    const next = connectorSearchReducer(latest, {
      type: "answered",
      query: "not",
      outcome: { status: "ok", suggestions: [KEY] },
    });
    expect(next).toBe(latest);
    expect(connectorSearchView(next).statusText).toBe("Recherche en cours…");
  });

  it("une réponse après l'effacement de la requête est ignorée", () => {
    const next = connectorSearchReducer(EMPTY_SEARCH_STATE, {
      type: "answered",
      query: "notion",
      outcome: { status: "unavailable" },
    });
    expect(next).toBe(EMPTY_SEARCH_STATE);
  });
});
