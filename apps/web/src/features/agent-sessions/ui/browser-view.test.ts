import { describe, expect, it } from "vitest";
import type { AgentBrowser, BrowserAction } from "../domain/browser-session";
import type { PermissionRequest } from "../domain/session-events";
import {
  browserAlt,
  browserView,
  browserWatchWanted,
  displayUrl,
  stopQuestion,
} from "./browser-view";

const browser = (extra: Partial<AgentBrowser> = {}): AgentBrowser => ({
  agentId: "a1",
  state: "active",
  url: "https://boutique-demo.fr/produit/mug",
  frame: null,
  actions: [],
  ...extra,
});
const action = (actionId: string, extra: Partial<BrowserAction> = {}): BrowserAction => ({
  actionId,
  kind: "click",
  url: "https://boutique-demo.fr/panier",
  outcome: "done",
  at: new Date(2026, 0, 1, 9, 5, 7).getTime(),
  ...extra,
});
const request = (requestId: string): PermissionRequest => ({
  requestId,
  agentId: "a1",
  taskId: "t1",
  toolUseId: "u1",
  tool: "mcp__open_space_browser__click",
  title: "Cliquer",
  input: {},
  truncated: false,
  expiresAt: 10,
});

describe("displayUrl", () => {
  it("garde l'hôte et le chemin, sans schéma, requête ni ancre", () => {
    expect(displayUrl("https://boutique-demo.fr/produit/mug?id=3#avis")).toBe(
      "boutique-demo.fr/produit/mug",
    );
    expect(displayUrl("https://boutique-demo.fr/")).toBe("boutique-demo.fr");
  });
  it("renvoie le texte tel quel s'il n'est pas une URL, coupé s'il est long", () => {
    expect(displayUrl("about:blank")).toBe("about:blank");
    expect(displayUrl("x".repeat(300)).length).toBeLessThanOrEqual(80);
  });
});

describe("browserAlt", () => {
  it("décrit dynamiquement la vue", () => {
    expect(browserAlt("Rémi", "https://boutique-demo.fr/produit/mug")).toBe(
      "Navigateur de Rémi : boutique-demo.fr/produit/mug",
    );
    expect(browserAlt("Rémi", undefined)).toBe("Navigateur de Rémi");
  });
});

describe("browserView", () => {
  it("affiche la vue en direct avec URL, profil isolé et état", () => {
    const view = browserView({ name: "Rémi", browser: browser(), permissions: [] });
    expect(view).toMatchObject({
      badge: { label: "EN DIRECT", live: true },
      url: "boutique-demo.fr/produit/mug",
      isolatedLabel: "profil isolé",
      stateLabel: "Rémi contrôle le navigateur",
      alt: "Navigateur de Rémi : boutique-demo.fr/produit/mug",
    });
  });

  it("libellés d'état : main prise, arrêté, démarrage", () => {
    const label = (state: AgentBrowser["state"]) =>
      browserView({ name: "Rémi", browser: browser({ state }), permissions: [] })!.stateLabel;
    expect(label("taken_over")).toBe("Vous avez la main");
    expect(label("stopped")).toBe("Navigateur arrêté");
    expect(label("starting")).toBe("Rémi ouvre le navigateur…");
  });

  it("n'est « EN DIRECT » ni arrêté ni au démarrage", () => {
    const badge = (state: AgentBrowser["state"]) =>
      browserView({ name: "Rémi", browser: browser({ state }), permissions: [] })!.badge;
    expect(badge("stopped")).toEqual({ label: "ARRÊTÉ", live: false });
    expect(badge("starting").live).toBe(false);
    expect(badge("taken_over").live).toBe(true);
  });

  it("n'a pas de vue sans navigateur ouvert (idle)", () => {
    expect(
      browserView({ name: "Rémi", browser: browser({ state: "idle" }), permissions: [] }),
    ).toBeNull();
  });

  it("boutons : prendre la main et arrêter quand l'agent pilote", () => {
    const { controls } = browserView({ name: "Rémi", browser: browser(), permissions: [] })!;
    expect(controls.primary).toEqual({ kind: "takeover", label: "Prendre la main", enabled: true });
    expect(controls.stop).toEqual({ label: "Arrêter", enabled: true });
  });

  it("boutons : rendre la main quand l'utilisateur l'a, rien d'actif une fois arrêté", () => {
    const taken = browserView({
      name: "Rémi",
      browser: browser({ state: "taken_over" }),
      permissions: [],
    })!;
    expect(taken.controls.primary).toEqual({
      kind: "resume",
      label: "Rendre la main",
      enabled: true,
    });
    expect(taken.controls.stop.enabled).toBe(true);
    const stopped = browserView({
      name: "Rémi",
      browser: browser({ state: "stopped" }),
      permissions: [],
    })!;
    expect(stopped.controls.primary.enabled).toBe(false);
    expect(stopped.controls.stop.enabled).toBe(false);
  });

  it("journal : le plus récent en premier, horodaté, avec les issues", () => {
    const view = browserView({
      name: "Rémi",
      browser: browser({
        actions: [
          action("x1", { kind: "navigate", url: "https://boutique-demo.fr/produit/mug" }),
          action("x2", { target: "bouton « Ajouter »" }),
          action("x3", {
            kind: "type",
            typedLength: 12,
            outcome: "failed",
            message: "Délai dépassé",
          }),
        ],
      }),
      permissions: [],
    })!;
    expect(view.log.map((l) => l.id)).toEqual(["x3", "x2", "x1"]);
    expect(view.log[0]).toMatchObject({
      title: "Saisit du texte (12 caractères)",
      outcomeLabel: "Échec",
      detail: "Délai dépassé",
      pending: false,
    });
    expect(view.log[1]).toMatchObject({ title: "Clique", detail: "bouton « Ajouter »" });
    expect(view.log[2]).toMatchObject({
      title: "Ouvre la page",
      detail: "boutique-demo.fr/produit/mug",
    });
    expect(view.log[1]!.time).toBe("09:05:07");
  });

  it("met en évidence l'action en attente d'accord", () => {
    const view = browserView({
      name: "Rémi",
      browser: browser({
        actions: [
          action("x1", { outcome: "awaiting_permission", sensitive: "purchase", requestId: "r1" }),
          action("x2"),
        ],
      }),
      permissions: [],
    })!;
    expect(view.log.find((l) => l.id === "x1")).toMatchObject({
      pending: true,
      outcomeLabel: "En attente de votre accord",
    });
    expect(view.log.find((l) => l.id === "x2")!.pending).toBe(false);
  });

  it("carte d'accord : action, site et risque, reliée à la demande de permission", () => {
    const view = browserView({
      name: "Rémi",
      browser: browser({
        actions: [
          action("x1", {
            target: "bouton « Passer la commande »",
            outcome: "awaiting_permission",
            sensitive: "purchase",
            requestId: "r1",
          }),
        ],
      }),
      permissions: [request("r0"), request("r1")],
    })!;
    expect(view.approval).toEqual({
      requestId: "r1",
      headline: "✋ Rémi demande votre accord",
      action: "Clique : bouton « Passer la commande »",
      site: "boutique-demo.fr",
      risk: "Peut valider un achat",
      denyLabel: "Refuser",
      allowLabel: "Autoriser une fois",
    });
  });

  it("pas de carte sans demande de permission correspondante", () => {
    const view = browserView({
      name: "Rémi",
      browser: browser({
        actions: [action("x1", { outcome: "awaiting_permission", requestId: "r1" })],
      }),
      permissions: [request("autre")],
    })!;
    expect(view.approval).toBeNull();
  });

  it("risque selon la raison sensible", () => {
    const risk = (sensitive: BrowserAction["sensitive"]) =>
      browserView({
        name: "Rémi",
        browser: browser({
          actions: [
            action("x1", {
              outcome: "awaiting_permission",
              ...(sensitive ? { sensitive } : {}),
              requestId: "r1",
            }),
          ],
        }),
        permissions: [request("r1")],
      })!.approval!.risk;
    expect(risk("form_submit")).toBe("Peut envoyer un formulaire");
    expect(risk("download")).toBe("Peut télécharger un fichier");
    expect(risk("domain_not_allowed")).toBe("Ce site n'est pas dans la liste autorisée");
    expect(risk(undefined)).toBe("Action sensible");
  });
});

describe("browserWatchWanted", () => {
  it("le flux n'est demandé que si la vue est affichée ET la page visible", () => {
    expect(browserWatchWanted({ shown: true, pageVisible: true })).toBe(true);
    expect(browserWatchWanted({ shown: true, pageVisible: false })).toBe(false);
    expect(browserWatchWanted({ shown: false, pageVisible: true })).toBe(false);
  });
});

describe("stopQuestion", () => {
  it("nomme l'agent", () => {
    expect(stopQuestion("Rémi")).toBe("Arrêter le navigateur de Rémi ?");
  });
});
