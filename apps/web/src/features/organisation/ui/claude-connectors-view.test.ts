import { describe, expect, it } from "vitest";
import type { ClaudeConnector } from "@open-space/shared/domain";
import {
  CONNECTORS_TEXT,
  EMPTY_CONNECTOR_FORM,
  claudeConnectorsView,
  connectorFormOf,
  connectorNoticeView,
  connectorRowView,
  validateConnectorForm,
} from "./claude-connectors-view";
import { INITIAL_CONNECTORS_STATE } from "../application/claude-connectors-state";

const slack: ClaudeConnector = {
  name: "slack",
  scope: "user",
  removable: true,
  transport: "http",
  url: "https://mcp.slack.com/mcp",
  status: "connected",
};
const figma: ClaudeConnector = {
  name: "claude.ai Figma",
  scope: "claudeai",
  removable: false,
  transport: "claudeai",
  status: "needs_auth",
};
const corporate: ClaudeConnector = {
  name: "wiki",
  scope: "managed",
  removable: false,
  transport: "stdio",
  program: "wiki-server",
  status: "failed",
};
const local: ClaudeConnector = {
  name: "fichiers",
  scope: "user",
  removable: true,
  transport: "stdio",
  program: "npx",
  status: "pending",
};

const READY = (connectors: readonly ClaudeConnector[], truncated = false) => ({
  ...INITIAL_CONNECTORS_STATE,
  list: { state: "ok" as const, connectors, truncated },
});

describe("section des connecteurs : états généraux", () => {
  it("ordinateur non relié : le message et rien d'autre", () => {
    expect(claudeConnectorsView(READY([slack]), { available: false })).toEqual({
      kind: "not_linked",
      message: "Reliez votre ordinateur pour voir les connecteurs de Claude Code",
    });
  });

  it("liste pas encore reçue : chargement", () => {
    expect(claudeConnectorsView(INITIAL_CONNECTORS_STATE, { available: true })).toEqual({
      kind: "loading",
    });
  });

  it("liste indisponible : un message, et « Actualiser » reste possible", () => {
    const view = claudeConnectorsView(
      { ...INITIAL_CONNECTORS_STATE, list: { state: "unavailable" } },
      { available: true },
    );
    expect(view).toEqual({
      kind: "unavailable",
      message: "Claude Code n'est pas disponible sur votre ordinateur.",
    });
  });

  it("liste vide : une mention, sans ligne", () => {
    expect(claudeConnectorsView(READY([]), { available: true })).toMatchObject({
      kind: "ready",
      rows: [],
      empty: "Aucun connecteur dans Claude Code pour le moment.",
      truncatedNote: null,
    });
  });

  it("liste tronquée : la mention le dit", () => {
    expect(claudeConnectorsView(READY([slack], true), { available: true })).toMatchObject({
      kind: "ready",
      truncatedNote: "Certains connecteurs ne sont pas affichés.",
    });
  });

  it("les lignes gardent l'ordre du bridge", () => {
    const view = claudeConnectorsView(READY([figma, slack]), { available: true });
    expect(view.kind === "ready" && view.rows.map((row) => row.name)).toEqual([
      "claude.ai Figma",
      "slack",
    ]);
  });
});

describe("ligne d'un connecteur", () => {
  it("connecteur personnel connecté : portée, état, adresse, « Retirer », pas de « Se connecter »", () => {
    expect(connectorRowView(slack, false)).toEqual({
      name: "slack",
      initial: "S",
      scopeLabel: "Ajouté par vous",
      statusLabel: "Connecté",
      tone: "ok",
      detail: "https://mcp.slack.com/mcp",
      login: null,
      remove: { label: "Retirer", accessibleLabel: "Retirer slack", disabled: false },
      note: null,
      autoAllow: null,
      awaitingConsent: false,
    });
  });

  it("connecteur claude.ai : « Se connecter » si besoin, mention « À retirer depuis claude.ai », jamais « Retirer »", () => {
    expect(connectorRowView(figma, false)).toMatchObject({
      scopeLabel: "claude.ai",
      statusLabel: "Connexion requise",
      tone: "warning",
      detail: null,
      login: {
        label: "Se connecter",
        accessibleLabel: "Se connecter à claude.ai Figma",
        disabled: false,
      },
      remove: null,
      note: "À retirer depuis claude.ai",
    });
  });

  it("connecteur géré : lecture seule, une commande locale ne se connecte jamais", () => {
    expect(connectorRowView(corporate, false)).toMatchObject({
      scopeLabel: "Géré par votre organisation",
      statusLabel: "Échec de connexion",
      tone: "error",
      detail: "Commande : wiki-server",
      login: null,
      remove: null,
      note: "Lecture seule : géré par votre organisation",
    });
  });

  it("commande locale personnelle : le programme seul est montré", () => {
    expect(connectorRowView(local, false)).toMatchObject({
      statusLabel: "En attente",
      tone: "neutral",
      detail: "Commande : npx",
      login: null,
    });
  });

  it("en cours : les boutons restent affichés mais désactivés", () => {
    const row = connectorRowView({ ...slack, status: "needs_auth" }, true);
    expect(row.login).toMatchObject({ disabled: true });
    expect(row.remove).toMatchObject({ disabled: true });
  });

  it("connecteur désactivé : état « Désactivé »", () => {
    expect(connectorRowView({ ...slack, status: "disabled" }, false)).toMatchObject({
      statusLabel: "Désactivé",
      tone: "neutral",
    });
  });

  it("le nom est une valeur non fiable : il n'est jamais interprété (texte brut, initiale sûre)", () => {
    const row = connectorRowView({ ...slack, name: "<img src=x onerror=alert(1)>" }, false);
    expect(row.name).toBe("<img src=x onerror=alert(1)>");
    expect(row.initial).toBe("I");
  });
});

describe("annonces", () => {
  it.each([
    [{ kind: "added", name: "docs" }, "ok", "Connecteur docs ajouté à Claude Code."],
    [{ kind: "removed", name: "docs" }, "ok", "Connecteur docs retiré de Claude Code."],
    [
      { kind: "login_started", name: "docs" },
      "ok",
      "Terminez la connexion de docs dans la fenêtre ouverte sur votre ordinateur.",
    ],
    [
      { kind: "add_failed", reason: "declined" },
      "error",
      "Ajout refusé sur votre ordinateur : rien n'a été modifié.",
    ],
    [
      { kind: "add_failed", reason: "no_local_approval" },
      "error",
      "Aucune fenêtre d'accord n'a pu s'afficher sur votre ordinateur : ouvrez l'application de bureau ou un terminal.",
    ],
    [
      { kind: "add_failed", reason: "already_exists" },
      "error",
      "Un connecteur de ce nom existe déjà dans Claude Code.",
    ],
    [
      { kind: "add_failed", reason: "invalid_connector" },
      "error",
      "Ce connecteur n'est pas valide : vérifiez son nom et son adresse.",
    ],
    [
      { kind: "add_failed", reason: "binary_not_found" },
      "error",
      "Claude Code est introuvable sur votre ordinateur.",
    ],
    [
      { kind: "add_failed", reason: "timeout" },
      "error",
      "L'accord n'a pas été donné à temps : réessayez.",
    ],
    [
      { kind: "add_failed", reason: "no_answer" },
      "error",
      "L'ordinateur n'a pas répondu : vérifiez qu'il est relié, puis réessayez.",
    ],
    [
      { kind: "add_failed", reason: "not_linked" },
      "error",
      "Reliez votre ordinateur pour modifier les connecteurs de Claude Code.",
    ],
    [{ kind: "add_failed", reason: "failed" }, "error", "L'ajout a échoué : réessayez."],
    [
      { kind: "remove_failed", name: "docs", reason: "declined" },
      "error",
      "Retrait de docs refusé sur votre ordinateur : rien n'a été modifié.",
    ],
    [
      { kind: "remove_failed", name: "docs", reason: "not_removable" },
      "error",
      "docs ne peut pas être retiré d'ici.",
    ],
    [
      { kind: "remove_failed", name: "docs", reason: "unknown_connector" },
      "error",
      "docs n'est plus dans Claude Code : actualisez la liste.",
    ],
    [
      { kind: "login_failed", name: "docs", reason: "no_terminal" },
      "error",
      "Aucun terminal n'a pu s'ouvrir sur votre ordinateur pour connecter docs.",
    ],
    [
      { kind: "login_failed", name: "docs", reason: "not_loginable" },
      "error",
      "docs ne peut pas être connecté dans son état actuel.",
    ],
    [
      { kind: "unlinked" },
      "error",
      "Reliez votre ordinateur pour modifier les connecteurs de Claude Code.",
    ],
  ] as const)("%j", (notice, tone, text) => {
    expect(connectorNoticeView(notice)).toEqual({ tone, text });
  });

  it("le nom d'un connecteur est inséré tel quel, jamais interprété", () => {
    expect(connectorNoticeView({ kind: "added", name: "<b>x</b>" }).text).toBe(
      "Connecteur <b>x</b> ajouté à Claude Code.",
    );
  });
});

describe("formulaire « Ajouter un connecteur »", () => {
  it("rappelle que les clés se saisissent sur l'ordinateur", () => {
    expect(CONNECTORS_TEXT.keys).toBe("Les clés éventuelles se saisissent sur l'ordinateur.");
  });

  it("à la création de l'entreprise : une note renvoie aux réglages, les connecteurs étant ceux de Claude Code", () => {
    expect(CONNECTORS_TEXT.afterCreation).toBe(
      "Les connecteurs viennent de Claude Code, sur votre ordinateur : retrouvez-les dans les outils de l'entreprise une fois celle-ci créée.",
    );
  });

  it("formulaire vide : serveur distant par défaut", () => {
    expect(EMPTY_CONNECTOR_FORM).toEqual({ name: "", transport: "http", url: "", command: "" });
  });

  it("distant : brouillon http avec nom et adresse", () => {
    expect(
      validateConnectorForm({
        name: " docs ",
        transport: "http",
        url: "https://docs.example.com/mcp",
        command: "",
      }),
    ).toEqual({
      ok: true,
      draft: { name: "docs", transport: "http", url: "https://docs.example.com/mcp" },
    });
  });

  it("local : brouillon stdio avec la commande, l'adresse ignorée", () => {
    expect(
      validateConnectorForm({
        name: "fichiers",
        transport: "stdio",
        url: "https://x",
        command: "npx -y serveur",
      }),
    ).toEqual({
      ok: true,
      draft: { name: "fichiers", transport: "stdio", command: "npx -y serveur" },
    });
  });

  it("refuse un nom invalide sur le champ « name »", () => {
    const result = validateConnectorForm({
      ...EMPTY_CONNECTOR_FORM,
      name: "Pas Un Slug",
      url: "https://x.example.com",
    });
    expect(result).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
  });

  it("refuse une adresse avec secret sur le champ « url »", () => {
    const result = validateConnectorForm({
      ...EMPTY_CONNECTOR_FORM,
      name: "docs",
      url: "https://u:p@docs.example.com/mcp",
    });
    expect(result).toMatchObject({ ok: false, errors: { url: expect.any(String) } });
  });

  it("refuse une adresse http non locale", () => {
    const result = validateConnectorForm({
      ...EMPTY_CONNECTOR_FORM,
      name: "docs",
      url: "http://docs.example.com",
    });
    expect(result).toMatchObject({ ok: false, errors: { url: expect.any(String) } });
  });

  it("refuse une commande avec un secret visible sur le champ « command »", () => {
    const result = validateConnectorForm({
      name: "x",
      transport: "stdio",
      url: "",
      command: "serveur --token=abc",
    });
    expect(result).toMatchObject({ ok: false, errors: { command: expect.any(String) } });
  });

  it("préremplit depuis une suggestion du registre ou un connecteur courant", () => {
    expect(
      connectorFormOf({ name: "slack", transport: "http", url: "https://mcp.slack.com/mcp" }),
    ).toEqual({
      name: "slack",
      transport: "http",
      url: "https://mcp.slack.com/mcp",
      command: "",
    });
  });
});

describe("interrupteur « Autoriser automatiquement » (#298)", () => {
  const trusted: ClaudeConnector = { ...slack, autoAllowed: true };

  it("masqué quand la version négociée ne connaît pas l'autorisation (inférieure à 28)", () => {
    expect(connectorRowView(slack, false).autoAllow).toBeNull();
    expect(connectorRowView(slack, false, { trustSupported: false }).autoAllow).toBeNull();
  });

  it("reflète autoAllowed : absent ou faux = désactivé, vrai = activé, avec un état en toutes lettres", () => {
    const off = connectorRowView(slack, false, { trustSupported: true }).autoAllow;
    const on = connectorRowView(trusted, false, { trustSupported: true }).autoAllow;
    expect(off).toMatchObject({ checked: false, stateLabel: "Désactivé", disabled: false });
    expect(on).toMatchObject({ checked: true, stateLabel: "Activé", disabled: false });
  });

  it("nomme le connecteur et porte l'avertissement", () => {
    expect(connectorRowView(slack, false, { trustSupported: true }).autoAllow).toMatchObject({
      label: "Autoriser automatiquement",
      accessibleLabel: "Autoriser automatiquement slack",
      warning: "Les agents agiront sans vous demander, y compris pour modifier.",
    });
  });

  it("un connecteur géré : désactivé, éteint, avec la raison", () => {
    expect(
      connectorRowView({ ...corporate, autoAllowed: true }, false, { trustSupported: true })
        .autoAllow,
    ).toMatchObject({
      checked: false,
      disabled: true,
      reason: "Géré par votre organisation : son autorisation ne peut pas être modifiée ici.",
    });
  });

  it("un connecteur claude.ai peut être autorisé", () => {
    expect(connectorRowView(figma, false, { trustSupported: true }).autoAllow).toMatchObject({
      disabled: false,
      reason: null,
    });
  });

  it("pendant une demande : désactivé, et « Confirmez sur votre ordinateur » seulement pour une activation", () => {
    const activating = connectorRowView(slack, false, { trustSupported: true, trusting: true });
    expect(activating.autoAllow?.disabled).toBe(true);
    expect(activating.awaitingConsent).toBe(true);
    const deactivating = connectorRowView(trusted, false, {
      trustSupported: true,
      trusting: false,
    });
    expect(deactivating.autoAllow?.disabled).toBe(true);
    expect(deactivating.awaitingConsent).toBe(false);
  });

  it("la section suit l'état : demandes en cours et version prise en charge", () => {
    const state = {
      ...READY([slack, { ...trusted, name: "notion" }]),
      trusting: { slack: true },
    };
    const view = claudeConnectorsView(state, { available: true, trustSupported: true });
    expect(view.kind === "ready" && view.rows.map((row) => row.autoAllow?.disabled)).toEqual([
      true,
      false,
    ]);
    const old = claudeConnectorsView(READY([slack]), { available: true });
    expect(old.kind === "ready" && old.rows[0]?.autoAllow).toBeNull();
  });

  it("annonces : activé, désactivé, et chaque raison d'échec en français, sans toucher à rien", () => {
    const text = (notice: Parameters<typeof connectorNoticeView>[0]) => connectorNoticeView(notice);
    expect(text({ kind: "trusted", name: "slack", trusted: true })).toEqual({
      tone: "ok",
      text: "Les agents utilisent désormais slack sans demander.",
    });
    expect(text({ kind: "trusted", name: "slack", trusted: false })).toEqual({
      tone: "ok",
      text: "Les agents demanderont de nouveau avant d'utiliser slack.",
    });
    const failed = (
      reason:
        "consent_refused" | "not_found" | "not_allowed" | "failed" | "no_answer" | "not_linked",
    ) => text({ kind: "trust_failed", name: "slack", trusted: true, reason });
    expect(failed("consent_refused")).toEqual({
      tone: "error",
      text: "Autorisation de slack refusée sur votre ordinateur : rien n'a été modifié.",
    });
    expect(failed("not_found").text).toContain("actualisez la liste");
    expect(failed("not_allowed").text).toContain("organisation");
    expect(failed("failed").text).toContain("réessayez");
    expect(failed("no_answer").text).toContain("n'a pas répondu");
    expect(failed("not_linked").text).toContain("Reliez votre ordinateur");
  });
});
