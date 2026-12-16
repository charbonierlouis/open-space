import { describe, expect, it } from "vitest";
import type { AddressDetection } from "../application/add-connector-by-address";
import {
  EMPTY_ADDRESS_STATE,
  addressFlowFor,
  addressReducer,
  addressView,
  connectName,
  detectedTransportFor,
  nameAfterDetection,
  readyDetectionFor,
  probeRefusalMessage,
  submitPlanFor,
  type AddressState,
} from "./address-form-view";

const KEY: Extract<AddressDetection, { kind: "key_required" }> = {
  kind: "key_required",
  url: "https://cle.exemple.fr/api",
  transport: "sse",
  name: "cle.exemple.fr",
};

const READY: Extract<AddressDetection, { kind: "ready" }> = {
  kind: "ready",
  url: "https://mcp.exemple.fr/mcp",
  transport: "http",
  name: "Exemple",
  domain: "mcp.exemple.fr",
  signIn: true,
};

describe("parcours selon la version de l'assistant", () => {
  it("« detect » dès la v20 et quand la version est inconnue (la sonde dira « non relié »)", () => {
    expect(addressFlowFor(20)).toBe("detect");
    expect(addressFlowFor(25)).toBe("detect");
    expect(addressFlowFor(null)).toBe("detect");
  });

  it("« legacy » pour un assistant sans tools.probe : le choix du mode reste dans « Avancé »", () => {
    expect(addressFlowFor(19)).toBe("legacy");
    expect(addressFlowFor(1)).toBe("legacy");
  });
});

describe("états de la saisie de l'adresse", () => {
  it("part de « saisie »", () => {
    expect(EMPTY_ADDRESS_STATE).toEqual({ phase: "input" });
  });

  it("saisie -> vérification -> prêt à connecter", () => {
    let state: AddressState = addressReducer(EMPTY_ADDRESS_STATE, {
      type: "checking",
      url: READY.url,
    });
    expect(state.phase).toBe("checking");
    state = addressReducer(state, { type: "detected", url: READY.url, detection: READY });
    expect(state).toEqual({ phase: "ready", detection: READY });
  });

  it("modifier l'adresse invalide toute détection : retour à « saisie »", () => {
    const ready = detectedState(READY.url, READY);
    expect(addressReducer(ready, { type: "edited" })).toEqual({ phase: "input" });
    const checking = addressReducer(EMPTY_ADDRESS_STATE, { type: "checking", url: READY.url });
    expect(addressReducer(checking, { type: "edited" })).toEqual({ phase: "input" });
  });

  it("un refus de la détection est une erreur, avec sa raison", () => {
    const state = detectedState(READY.url, { kind: "refused", reason: "not_mcp" });
    expect(state).toEqual({ phase: "error", reason: "not_mcp" });
  });

  it("une clé requise est son propre état, avec la détection (l'écran ouvre « Avancé »)", () => {
    expect(detectedState(READY.url, KEY)).toEqual({ phase: "key_required", detection: KEY });
  });

  it("une détection périmée n'écrase pas une adresse plus récente", () => {
    const other = "https://autre.exemple.fr/mcp";
    // L'adresse A est en cours de vérification, puis l'utilisateur passe à B.
    let state = addressReducer(EMPTY_ADDRESS_STATE, { type: "checking", url: READY.url });
    state = addressReducer(state, { type: "edited" });
    state = addressReducer(state, { type: "checking", url: other });
    // La réponse tardive de A arrive : ignorée.
    expect(addressReducer(state, { type: "detected", url: READY.url, detection: READY })).toEqual({
      phase: "checking",
      url: other,
    });
  });

  it("une détection arrivée après une modification est ignorée", () => {
    let state = addressReducer(EMPTY_ADDRESS_STATE, { type: "checking", url: READY.url });
    state = addressReducer(state, { type: "edited" });
    expect(addressReducer(state, { type: "detected", url: READY.url, detection: READY })).toEqual({
      phase: "input",
    });
  });

  it("une détection sans vérification en cours est ignorée", () => {
    expect(
      addressReducer(EMPTY_ADDRESS_STATE, { type: "detected", url: READY.url, detection: READY }),
    ).toEqual({ phase: "input" });
  });
});

function detectedState(url: string, detection: AddressDetection): AddressState {
  const checking = addressReducer(EMPTY_ADDRESS_STATE, { type: "checking", url });
  return addressReducer(checking, { type: "detected", url, detection });
}

describe("réutilisation d'une détection", () => {
  it("une détection prête n'est réutilisée que pour la même adresse", () => {
    const state = detectedState(READY.url, READY);
    expect(readyDetectionFor(state, ` ${READY.url} `)).toBe(READY);
    expect(readyDetectionFor(state, "https://autre.fr/mcp")).toBeNull();
    expect(readyDetectionFor(EMPTY_ADDRESS_STATE, READY.url)).toBeNull();
  });

  it("le transport détecté (prêt ou clé requise) suit l'adresse, jamais une autre", () => {
    const sse = { ...READY, transport: "sse" as const };
    expect(detectedTransportFor(detectedState(sse.url, sse), sse.url)).toBe("sse");
    expect(detectedTransportFor(detectedState(KEY.url, KEY), KEY.url)).toBe("sse");
    expect(
      detectedTransportFor(detectedState(KEY.url, KEY), "https://autre.fr/mcp"),
    ).toBeUndefined();
    expect(detectedTransportFor(EMPTY_ADDRESS_STATE, KEY.url)).toBeUndefined();
  });
});

describe("nom du connecteur", () => {
  it("après une détection, le nom proposé remplace un nom non touché, jamais un nom saisi", () => {
    expect(nameAfterDetection({ touched: false, current: "ancien", suggested: "Exemple" })).toBe(
      "Exemple",
    );
    expect(nameAfterDetection({ touched: true, current: "Mon nom", suggested: "Exemple" })).toBe(
      "Mon nom",
    );
  });

  it("à « Connecter », le nom saisi est gardé, sinon le nom proposé", () => {
    expect(connectName({ touched: true, current: "Mon nom", suggested: "Exemple" })).toBe(
      "Mon nom",
    );
    expect(connectName({ touched: false, current: "Déjà là", suggested: "Exemple" })).toBe(
      "Déjà là",
    );
    expect(connectName({ touched: false, current: "  ", suggested: "Exemple" })).toBe("Exemple");
  });
});

describe("addressView", () => {
  it("saisie : bouton « Connecter » actif, rien d'annoncé, pas de nom ni de domaine", () => {
    expect(addressView(EMPTY_ADDRESS_STATE)).toEqual({
      statusText: null,
      error: null,
      ready: null,
      advancedOpen: false,
      connect: { label: "Connecter", disabled: false },
    });
  });

  it("vérification : annoncée, bouton inactif", () => {
    const view = addressView({ phase: "checking", url: READY.url });
    expect(view.statusText).toBe("Vérification de l'adresse…");
    expect(view.connect).toEqual({ label: "Vérification…", disabled: true });
    expect(view.error).toBeNull();
  });

  it("prêt à connecter : le domaine est annoncé et le nom est proposé à la modification", () => {
    const view = addressView({ phase: "ready", detection: READY });
    expect(view.ready).toEqual({ domain: "mcp.exemple.fr", name: "Exemple" });
    expect(view.statusText).toBe("Serveur détecté : mcp.exemple.fr.");
    expect(view.connect).toEqual({ label: "Connecter", disabled: false });
  });

  it("prêt sans domaine lisible : annonce générique", () => {
    const view = addressView({ phase: "ready", detection: { ...READY, domain: null } });
    expect(view.statusText).toBe("Serveur détecté.");
  });

  it("erreur : le message va sur le champ, rien n'est annoncé en statut", () => {
    const view = addressView({ phase: "error", reason: "unreachable" });
    expect(view.error).toBe(probeRefusalMessage("unreachable"));
    expect(view.statusText).toBeNull();
    expect(view.ready).toBeNull();
  });

  it("clé requise : « Avancé » s'ouvre et la clé est dite se saisir sur l'ordinateur", () => {
    const view = addressView({ phase: "key_required", detection: KEY });
    expect(view.advancedOpen).toBe(true);
    expect(view.statusText).toMatch(/clé d'accès/i);
    expect(view.statusText).toMatch(/ordinateur/i);
    expect(view.error).toBeNull();
  });
});

describe("messages de refus de la détection", () => {
  const reasons = [
    "not_mcp",
    "unreachable",
    "invalid",
    "forbidden_address",
    "rate_limited",
    "not_linked",
    "timeout",
    "failed",
  ] as const;

  it("chaque raison a un message clair, distinct, en français", () => {
    const messages = reasons.map(probeRefusalMessage);
    expect(new Set(messages).size).toBe(reasons.length);
    for (const message of messages) expect(message).toMatch(/[a-zé]{4,}/i);
  });

  it("dit ce qui ne va pas, sans jargon réseau", () => {
    expect(probeRefusalMessage("not_mcp")).toMatch(/pas un serveur MCP/);
    expect(probeRefusalMessage("invalid")).toMatch(/adresse/i);
    expect(probeRefusalMessage("forbidden_address")).toMatch(/Avancé/);
    expect(probeRefusalMessage("rate_limited")).toMatch(/réessayez/i);
    expect(probeRefusalMessage("not_linked")).toMatch(/Reliez/);
    expect(probeRefusalMessage("failed")).toMatch(/pas pu vérifier cette adresse/);
    expect(probeRefusalMessage("failed")).not.toMatch(/pas valide/);
  });
});

describe("ce que fait « Connecter » selon le parcours et le mode", () => {
  it("détection : l'adresse est sondée puis ajoutée et liée", () => {
    expect(submitPlanFor("detect", "sign-in")).toEqual({ kind: "detect", label: "Connecter" });
  });

  it("clé d'accès (« Avancé ») : ajoute puis demande la liaison, la clé se saisit sur l'ordinateur", () => {
    expect(submitPlanFor("detect", "access-key")).toEqual({ kind: "key", label: "Connecter" });
  });

  it("commande locale : ajout seul, avec le bouton historique", () => {
    expect(submitPlanFor("detect", "local-command")).toEqual({
      kind: "form",
      label: "Ajouter le connecteur",
    });
  });

  it("assistant ancien : le formulaire d'avant, quel que soit le mode", () => {
    for (const mode of ["sign-in", "access-key", "local-command"] as const) {
      expect(submitPlanFor("legacy", mode)).toEqual({
        kind: "form",
        label: "Ajouter le connecteur",
      });
    }
  });
});
