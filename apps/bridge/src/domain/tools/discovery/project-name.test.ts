import { TOOL_CONTROL_CHARACTERS as CONTROL } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { projectNameOf } from "./project-name";

describe("projectNameOf — nom d'un projet (jamais son chemin)", () => {
  it.each([
    ["/home/alice/work/shop", "shop"],
    ["/home/alice/work/shop/", "shop"],
    ["C:\\Users\\alice\\shop", "shop"],
    ["shop", "shop"],
  ])("%s → %s", (path, name) => {
    expect(projectNameOf(path)).toBe(name);
  });

  it("n'émet jamais le chemin", () => {
    expect(projectNameOf("/home/alice/secret-dir/shop")).not.toContain("alice");
  });

  it("neutralise les caractères de contrôle et de direction", () => {
    const name = projectNameOf("/work/a\u0007b\u202ec");
    expect(name).not.toMatch(CONTROL);
    expect(name).not.toContain("\u202e");
  });

  it("coupe à 255 caractères", () => {
    expect(projectNameOf(`/work/${"x".repeat(400)}`).length).toBe(255);
  });

  it("racine ou chemin vide : nom par défaut non vide", () => {
    expect(projectNameOf("/")).not.toBe("");
    expect(projectNameOf("")).not.toBe("");
  });
});
