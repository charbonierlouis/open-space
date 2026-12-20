import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { TOOLS_TEXT } from "./company-tools-view";
import { EMPTY_PLUGIN_FORM, validatePluginForm } from "./plugin-form-view";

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
