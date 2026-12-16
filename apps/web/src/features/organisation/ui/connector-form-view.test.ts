import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import {
  CONNECTION_MODES,
  EMPTY_CONNECTOR_FORM,
  EMPTY_PLUGIN_FORM,
  connectionModeOf,
  connectionModesFor,
  connectorErrorOf,
  connectorFieldsFor,
  linkMethodFor,
  oauthUpdateNotice,
  validateConnectorForm,
  validatePluginForm,
} from "./connector-form-view";
import { TOOLS_TEXT } from "./company-tools-view";

const remote = { ...EMPTY_CONNECTOR_FORM, name: "Docs", url: "https://docs.example.com/mcp" };

describe("modes de connexion", () => {
  it("trois modes : se connecter avec le service, clé d'accès, commande locale (avancé)", () => {
    expect(CONNECTION_MODES.map((mode) => [mode.value, mode.label])).toEqual([
      ["sign-in", "Se connecter avec le service"],
      ["access-key", "Clé d'accès"],
      ["local-command", "Commande locale (avancé)"],
    ]);
  });

  it("la commande locale porte un avertissement clair, les autres non", () => {
    const warnings = CONNECTION_MODES.map((mode) => mode.warning);
    expect(warnings[0]).toBeNull();
    expect(warnings[1]).toBeNull();
    expect(warnings[2]).toContain("sur votre ordinateur");
    expect(warnings[2]).toContain("confiance");
  });

  it("la clé d'accès n'est jamais saisie ici : elle sera demandée sur l'ordinateur", () => {
    const accessKey = CONNECTION_MODES.find((mode) => mode.value === "access-key")!;
    expect(accessKey.hint).toContain("sur votre ordinateur");
  });

  it("aucun champ ne sert à saisir un secret, quel que soit le mode", () => {
    for (const mode of CONNECTION_MODES) {
      for (const field of connectorFieldsFor(mode.value)) {
        expect(field).not.toMatch(/key|token|secret|password|header|env/i);
      }
    }
  });

  it("champs affichés : l'adresse pour un service ; commande et arguments en local", () => {
    expect(connectorFieldsFor("sign-in")).toEqual(["name", "url"]);
    expect(connectorFieldsFor("access-key")).toEqual(["name", "url"]);
    expect(connectorFieldsFor("local-command")).toEqual(["name", "command", "args"]);
  });

  it("le mode se déduit du transport (rien n'est mémorisé côté serveur)", () => {
    expect(connectionModeOf(toolFixture({ transport: "stdio" }))).toBe("local-command");
    expect(connectionModeOf(toolFixture({ transport: "http" }))).toBe("remote");
    expect(connectionModeOf(toolFixture({ transport: "sse" }))).toBe("remote");
  });
});

describe("validateConnectorForm : connecteur distant", () => {
  it("adresse https valide : brouillon http, sans secret", () => {
    const result = validateConnectorForm([], remote);
    expect(result).toEqual({
      ok: true,
      draft: {
        kind: "connector",
        name: "Docs",
        transport: "http",
        url: "https://docs.example.com/mcp",
      },
      tool: expect.objectContaining({ id: "docs", transport: "http" }),
    });
  });

  it("une adresse qui finit par /sse utilise le transport sse", () => {
    const result = validateConnectorForm([], { ...remote, url: "https://x.example.com/sse" });
    expect(result.ok && result.draft.transport).toBe("sse");
  });

  it("le mode « clé d'accès » donne le même brouillon (la clé n'est pas dans l'outil)", () => {
    const result = validateConnectorForm([], { ...remote, mode: "access-key" });
    expect(result.ok && result.draft).toEqual({
      kind: "connector",
      name: "Docs",
      transport: "http",
      url: "https://docs.example.com/mcp",
    });
  });

  it("un secret dans l'adresse est refusé sur le champ « adresse »", () => {
    const result = validateConnectorForm([], {
      ...remote,
      url: "https://docs.example.com/mcp?token=abc",
    });
    expect(result).toMatchObject({ ok: false, errors: { url: expect.stringContaining("secret") } });
  });

  it("des identifiants dans l'adresse sont refusés sur le champ « adresse »", () => {
    const result = validateConnectorForm([], { ...remote, url: "https://u:p@docs.example.com" });
    expect(result).toMatchObject({ ok: false, errors: { url: expect.any(String) } });
  });

  it("une adresse http distante ou illisible est refusée sur le champ « adresse »", () => {
    expect(validateConnectorForm([], { ...remote, url: "http://docs.example.com" }).ok).toBe(false);
    expect(validateConnectorForm([], { ...remote, url: "pas une adresse" })).toMatchObject({
      ok: false,
      errors: { url: "URL invalide." },
    });
  });

  it("un nom vide est refusé sur le champ « nom »", () => {
    expect(validateConnectorForm([], { ...remote, name: "  " })).toMatchObject({
      ok: false,
      errors: { name: expect.any(String) },
    });
  });

  it("un nom sans lettre ni chiffre (identifiant impossible) est refusé sur le champ « nom »", () => {
    const result = validateConnectorForm([], { ...remote, name: "!!!" });
    expect(result).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
  });

  it("le slug « browser » est réservé : refusé sur le champ « nom »", () => {
    const result = validateConnectorForm([], { ...remote, name: "Browser" });
    expect(result).toMatchObject({
      ok: false,
      errors: { name: expect.stringContaining("réservé") },
    });
  });

  it("un connecteur du même nom existe déjà : refusé sur le champ « nom »", () => {
    const result = validateConnectorForm([toolFixture({ id: "docs" })], remote);
    expect(result).toMatchObject({
      ok: false,
      errors: { name: "Un outil de ce nom existe déjà dans l'entreprise." },
    });
  });

  it("le champ commande saisi par erreur dans un mode distant n'est pas envoyé", () => {
    const result = validateConnectorForm([], { ...remote, command: "rm -rf /" });
    expect(result.ok && result.draft).not.toHaveProperty("command");
  });
});

describe("validateConnectorForm : commande locale (avancé)", () => {
  const local = {
    ...EMPTY_CONNECTOR_FORM,
    mode: "local-command" as const,
    name: "Mon serveur",
    command: "npx",
    args: "-y mon-serveur-mcp",
  };

  it("commande et arguments : un brouillon stdio", () => {
    const result = validateConnectorForm([], local);
    expect(result.ok && result.draft).toEqual({
      kind: "connector",
      name: "Mon serveur",
      transport: "stdio",
      command: "npx -y mon-serveur-mcp",
    });
  });

  it("sans arguments : la commande seule", () => {
    const result = validateConnectorForm([], { ...local, args: "  " });
    expect(result.ok && result.draft.command).toBe("npx");
  });

  it("commande vide : refusée sur le champ « commande » (les arguments seuls ne tiennent pas lieu)", () => {
    expect(validateConnectorForm([], { ...local, command: "" })).toMatchObject({
      ok: false,
      errors: { command: expect.any(String) },
    });
  });

  it("un jeton dans les arguments est refusé sur le champ « arguments »", () => {
    const result = validateConnectorForm([], { ...local, args: "--token abc123" });
    expect(result).toMatchObject({
      ok: false,
      errors: { args: expect.stringContaining("secret") },
    });
    expect(result.ok || result.errors.command).toBeUndefined();
  });

  it("un métacaractère de shell dans les arguments est refusé sur le champ « arguments »", () => {
    const result = validateConnectorForm([], { ...local, args: "x; rm -rf /" });
    expect(result).toMatchObject({
      ok: false,
      errors: { args: expect.stringContaining("caractère de shell") },
    });
    expect(result.ok || result.errors.command).toBeUndefined();
  });

  it("un guillemet dans les arguments est refusé sur le champ « arguments » (#117)", () => {
    const result = validateConnectorForm([], { ...local, args: '"mon serveur"' });
    expect(result).toMatchObject({
      ok: false,
      errors: { args: expect.stringContaining("guillemet") },
    });
    expect(result.ok || result.errors.command).toBeUndefined();
  });

  it.each(["./serveur", "/usr/bin/node"])(
    "un programme qui n'est pas un nom nu (%s) est refusé sur « commande » (#117)",
    (command) => {
      const result = validateConnectorForm([], { ...local, command });
      expect(result).toMatchObject({
        ok: false,
        errors: { command: expect.stringContaining("nom de programme") },
      });
    },
  );

  it("un métacaractère dans la commande elle-même reste refusé sur « commande »", () => {
    const result = validateConnectorForm([], { ...local, command: "npx; rm", args: "" });
    expect(result).toMatchObject({
      ok: false,
      errors: { command: expect.stringContaining("caractère de shell") },
    });
  });

  it("l'adresse saisie par erreur n'est pas envoyée avec une commande", () => {
    const result = validateConnectorForm([], { ...local, url: "https://x.example.com" });
    expect(result.ok && result.draft).not.toHaveProperty("url");
  });
});

describe("validateConnectorForm : limite de l'entreprise", () => {
  it("trop d'outils : refus affiché sur le formulaire, pas sur un champ", () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      toolFixture({ id: `t${index}`, name: `T${index}` }),
    );
    const result = validateConnectorForm(many, remote);
    expect(result).toMatchObject({ ok: false, errors: { form: expect.stringContaining("50") } });
  });
});

describe("validatePluginForm : plugin local", () => {
  it("chemin relatif : un brouillon de plugin", () => {
    const result = validatePluginForm([], { name: "Style", path: "plugins/style" });
    expect(result.ok && result.draft).toEqual({
      kind: "plugin",
      name: "Style",
      path: "plugins/style",
    });
  });

  it("chemin absolu, ~ ou « .. » : refusé sur le champ « chemin »", () => {
    for (const path of ["/etc/plugin", "~/plugin", "C:\\plugin", "../plugin", "a/../b"]) {
      expect(validatePluginForm([], { name: "Style", path })).toMatchObject({
        ok: false,
        errors: { path: expect.stringContaining("relatif") },
      });
    }
  });

  it("nom vide ou déjà pris : refusé sur le champ « nom »", () => {
    expect(validatePluginForm([], { ...EMPTY_PLUGIN_FORM, path: "p" })).toMatchObject({
      ok: false,
      errors: { name: expect.any(String) },
    });
    expect(
      validatePluginForm([toolFixture({ id: "style" })], { name: "Style", path: "p" }),
    ).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
  });

  it("l'avertissement : un plugin peut exécuter du code", () => {
    expect(TOOLS_TEXT.pluginWarning).toBe(
      "Un plugin peut exécuter du code sur votre ordinateur : n'ajoutez que des plugins de confiance.",
    );
  });
});

describe("CONNECTION_MODES : accord sur l'ordinateur (#156)", () => {
  it("ne renvoie jamais au terminal : l'accord se donne aussi dans l'app de bureau", () => {
    for (const mode of CONNECTION_MODES) {
      expect(mode.hint).not.toMatch(/terminal/i);
    }
  });
});

describe("méthode de liaison (#191)", () => {
  it("« Clé d'accès » impose la clé ; les autres modes laissent le serveur décider", () => {
    expect(linkMethodFor("access-key")).toBe("access_key");
    expect(linkMethodFor("sign-in")).toBeUndefined();
    expect(linkMethodFor("local-command")).toBeUndefined();
  });
});

describe("assistant trop ancien pour la connexion du service (#191)", () => {
  const text = "Mettez à jour l'assistant pour vous connecter";

  it("propose la mise à jour à partir de la v13", () => {
    expect(oauthUpdateNotice("sign-in", 18)).toEqual({ text, action: "bridge.update" });
    expect(oauthUpdateNotice("sign-in", 13)).toEqual({ text, action: "bridge.update" });
  });

  it("sans action avant la v13 (l'assistant ne sait pas se mettre à jour)", () => {
    expect(oauthUpdateNotice("sign-in", 12)).toEqual({ text, action: null });
  });

  it("rien à signaler à la v19, version inconnue, clé d'accès ou commande locale", () => {
    expect(oauthUpdateNotice("sign-in", 19)).toBeNull();
    expect(oauthUpdateNotice("sign-in", null)).toBeNull();
    expect(oauthUpdateNotice("access-key", 12)).toBeNull();
    expect(oauthUpdateNotice("local-command", 12)).toBeNull();
  });
});

describe("choix de mode selon le parcours (#194)", () => {
  it("assistant ancien : les trois modes, dont « Se connecter avec le service »", () => {
    expect(connectionModesFor("legacy").map((mode) => mode.value)).toEqual([
      "sign-in",
      "access-key",
      "local-command",
    ]);
  });

  it("détection : « Se connecter avec le service » disparaît, remplacée par la détection automatique", () => {
    const modes = connectionModesFor("detect");
    expect(modes.map((mode) => mode.value)).toEqual(["sign-in", "access-key", "local-command"]);
    expect(modes.map((mode) => mode.label)).not.toContain("Se connecter avec le service");
    expect(modes[0]!.label).toBe("Détection automatique");
  });

  it("la commande locale garde son avertissement dans les deux parcours", () => {
    for (const flow of ["detect", "legacy"] as const) {
      expect(
        connectionModesFor(flow).find((mode) => mode.value === "local-command")!.warning,
      ).toMatch(/exécutée sur votre ordinateur/);
    }
  });
});

describe("refus du domaine rendus sur un champ (#194)", () => {
  it("un nom déjà pris est rendu sur « nom »", () => {
    expect(
      connectorErrorOf({ code: "tool_exists", message: "Un outil « x » existe déjà." }, "Exemple"),
    ).toEqual({ field: "name", message: "Un outil de ce nom existe déjà dans l'entreprise." });
  });
});

describe("transport détecté par le bridge (#194)", () => {
  it("le transport annoncé l'emporte sur la règle « /sse » de l'adresse", () => {
    const result = validateConnectorForm([], remote, "sse");
    expect(result.ok && result.draft).toMatchObject({ transport: "sse", url: remote.url });
  });

  it("sans transport annoncé, la règle de l'adresse s'applique toujours", () => {
    const result = validateConnectorForm([], remote);
    expect(result.ok && result.draft).toMatchObject({ transport: "http" });
  });
});
